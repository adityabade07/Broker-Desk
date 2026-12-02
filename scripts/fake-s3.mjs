// A tiny fake S3 server for testing the cloud-storage path without a real bucket. Usage: DIR=/tmp/s3 node scripts/fake-s3.mjs
import S3rver from "s3rver";
const s = new S3rver({ port: 4570, address: "127.0.0.1", silent: true, directory: process.env.DIR ?? "/tmp/fake-s3", configureBuckets: [{ name: "media", configs: [] }] });
await s.run(); console.log("fake s3 ready");
