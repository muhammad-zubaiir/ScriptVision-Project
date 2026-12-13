
require('dotenv').config({ path: '.env.local' });

const mongoose = require('mongoose');
const { MongoClient } = mongoose.mongo;

async function main() {
    const sourceClient = new MongoClient(process.env.MONGODB_URI);
    const targetClient = new MongoClient(process.env.NEW_MONGODB_URI);

    try {
        if (!process.env.MONGODB_URI || !process.env.NEW_MONGODB_URI) {
            throw new Error('Old or new MongoDB URI is missing.');
        }

        await sourceClient.connect();
        await targetClient.connect();

        const sourceDB = sourceClient.db('scriptvision');
        const targetDB = targetClient.db('scriptvision');

        console.log('Both MongoDB connections successful.');

        // Safety check: destination must be empty
        const existing = await targetDB
            .listCollections({}, { nameOnly: true })
            .toArray();

        if (existing.some(c => !c.name.startsWith('system.'))) {
            throw new Error(
                'Destination is not empty. Migration stopped for safety.'
            );
        }

        const collections = await sourceDB
            .listCollections({}, { nameOnly: false })
            .toArray();

        const userCollections = collections.filter(
            c => !c.name.startsWith('system.')
        );

        if (!userCollections.length) {
            throw new Error('No source collections found.');
        }

        if (userCollections.some(c => c.type !== 'collection')) {
            throw new Error('A view was found. Migration stopped for safety.');
        }

        let totalDocuments = 0;

        for (const info of userCollections) {
            console.log(`\nCopying: ${info.name}`);

            const sourceCollection = sourceDB.collection(info.name);

            await targetDB.createCollection(
                info.name,
                info.options || {}
            );

            const targetCollection = targetDB.collection(info.name);

            // Copy indexes except automatic _id index
            const indexes = await sourceCollection.listIndexes().toArray();

            const indexSpecs = indexes
                .filter(index => index.name !== '_id_')
                .map(({ v, ns, ...index }) => index);

            if (indexSpecs.length) {
                await targetCollection.createIndexes(indexSpecs);
            }

            // Copy documents while preserving their original IDs
            const documents = await sourceCollection.find({}).toArray();

            if (documents.length) {
                await targetCollection.insertMany(documents, {
                    ordered: true
                });
            }

            const sourceCount = await sourceCollection.countDocuments();
            const targetCount = await targetCollection.countDocuments();

            if (sourceCount !== targetCount) {
                throw new Error(`Count mismatch in ${info.name}`);
            }

            totalDocuments += targetCount;

            console.log(
                `${info.name}: ${sourceCount} -> ${targetCount} documents`
            );
        }

        console.log('\n================================');
        console.log('MIGRATION SUCCESSFUL!');
        console.log('Collections:', userCollections.length);
        console.log('Total documents:', totalDocuments);
        console.log('================================');

    } finally {
        await Promise.allSettled([
            sourceClient.close(),
            targetClient.close()
        ]);
    }
}

main().catch(error => {
    console.error('\nMigration stopped:', error.message);
    console.error('Do not run the script again until we check the issue.');
    process.exitCode = 1;
});
