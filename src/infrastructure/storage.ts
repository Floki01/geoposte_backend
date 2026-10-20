import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { env } from "../config/env.js";

const { bucket } = env.storage;

const client = new S3Client({
  endpoint: `${env.storage.useSSL ? "https" : "http"}://${env.storage.endpoint}:${env.storage.port}`,
  region: "us-east-1",
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: {
    accessKeyId: env.storage.accessKey,
    secretAccessKey: env.storage.secretKey,
  },
});

const DELETE_BATCH_SIZE = 1000;

let bucketReady: Promise<void> | undefined;

function ensureBucket(): Promise<void> {
  bucketReady ??= (async () => {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
    } catch {
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
    }
  })().catch((error: unknown) => {
    bucketReady = undefined;
    throw error;
  });

  return bucketReady;
}

export interface FileToStore {
  key: string;
  localPath: string;
  contentType: string;
  size: number;
}

export async function storeFile(file: FileToStore): Promise<void> {
  await ensureBucket();
  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: file.key,
      Body: createReadStream(file.localPath),
      ContentType: file.contentType,
      ContentLength: file.size,
    }),
  );
}

export interface StoredFile {
  body: Readable;
  contentType: string | undefined;
  contentLength: number | undefined;
}

/** Returns null when the object does not exist. */
export async function readFile(key: string): Promise<StoredFile | null> {
  try {
    const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!(object.Body instanceof Readable)) {
      throw new Error(`El almacenamiento no devolvió un flujo legible para ${key}`);
    }
    return { body: object.Body, contentType: object.ContentType, contentLength: object.ContentLength };
  } catch (error) {
    if (error instanceof NoSuchKey) {
      return null;
    }
    throw error;
  }
}

export async function deleteFiles(keys: string[]): Promise<void> {
  for (let start = 0; start < keys.length; start += DELETE_BATCH_SIZE) {
    const batch = keys.slice(start, start + DELETE_BATCH_SIZE);
    await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: batch.map((key) => ({ Key: key })), Quiet: true },
      }),
    );
  }
}

export async function fileExists(key: string): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}
