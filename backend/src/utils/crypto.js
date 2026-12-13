const crypto = require("node:crypto");

function encryptionKey() {
    const secret = process.env.DATA_ENCRYPTION_KEY;
    if (!secret) throw new Error("DATA_ENCRYPTION_KEY is required to store scripts securely.");
    return crypto.createHash("sha256").update(secret, "utf8").digest();
}

function encrypt(value) {
    if (!value) return "";
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

function decrypt(value) {
    if (!value) return "";
    const [version, iv, tag, ciphertext] = value.split(".");
    if (version !== "v1" || !iv || !tag || !ciphertext) throw new Error("Encrypted script data is invalid.");
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}

module.exports = { encrypt, decrypt };
