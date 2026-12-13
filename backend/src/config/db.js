const mongoose = require("mongoose");

async function connectDB() {
    // Accept the existing MONGODB_URL key as well as the documented MONGODB_URI name.
    const mongoUri = process.env.MONGODB_URI || process.env.MONGODB_URL;

    if (!mongoUri) {
        throw new Error("MONGODB_URI (or MONGODB_URL) is missing. Add it to the backend .env file.");
    }

    await mongoose.connect(mongoUri);
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid') throw Object.assign(new Error('ScriptVision requires MongoDB Atlas or a replica set for reliable project transactions.'), { code: 'REPLICA_SET_REQUIRED' });
    console.log("MongoDB connected successfully");
}

module.exports = connectDB;
