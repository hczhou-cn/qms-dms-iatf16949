import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import * as Minio from 'minio';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private useMinio = false;
  private minioClient: Minio.Client | null = null;
  private bucket = 'qms-documents';
  private localDir: string;

  constructor(private readonly config: ConfigService) {
    this.localDir = path.resolve(
      this.config.get<string>('LOCAL_STORAGE_DIR') || './data/uploads',
    );
    this.bucket = this.config.get<string>('MINIO_BUCKET') || 'qms-documents';
  }

  async onModuleInit() {
    const storageType = this.config.get<string>('STORAGE_TYPE') || 'local';
    if (storageType === 'minio') {
      try {
        this.minioClient = new Minio.Client({
          endPoint: this.config.get<string>('MINIO_ENDPOINT') || 'minio',
          port: parseInt(this.config.get<string>('MINIO_PORT') || '9000', 10),
          useSSL: this.config.get<string>('MINIO_USE_SSL') === 'true',
          accessKey: this.config.get<string>('MINIO_ACCESS_KEY') || 'minioadmin',
          secretKey: this.config.get<string>('MINIO_SECRET_KEY') || 'minioadmin123',
        });
        const exists = await this.minioClient.bucketExists(this.bucket);
        if (!exists) {
          await this.minioClient.makeBucket(this.bucket);
        }
        this.useMinio = true;
        this.logger.log(`MinIO storage initialized (bucket: ${this.bucket})`);
        return;
      } catch (err: any) {
        if (process.env.NODE_ENV === 'production') {
          this.logger.error(
            `[STORAGE_FAIL_FAST] Production MinIO initialization failed: ${err?.message}. Refusing to fall back to ephemeral container disk!`,
          );
          throw err;
        }
        this.logger.warn(
          `MinIO connection failed (${err?.message}); falling back to local filesystem storage (development only).`,
        );
      }
    }

    if (!fs.existsSync(this.localDir)) {
      fs.mkdirSync(this.localDir, { recursive: true });
    }
    this.logger.log(`Local storage initialized at ${this.localDir}`);
  }

  async putObject(
    buffer: Buffer,
    originalName: string,
    mimeType = 'application/octet-stream',
    folder = 'docs',
  ): Promise<{ storageKey: string; size: number }> {
    const safeExt = path.extname(originalName || '').replace(/[^a-zA-Z0-9.]/g, '');
    const storageKey = `${folder}/${new Date().toISOString().slice(0, 10)}/${uuidv4()}${safeExt}`;

    if (this.useMinio && this.minioClient) {
      await this.minioClient.putObject(this.bucket, storageKey, buffer, buffer.length, {
        'Content-Type': mimeType,
      });
      return { storageKey, size: buffer.length };
    }

    const fullPath = path.join(this.localDir, storageKey);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);
    return { storageKey, size: buffer.length };
  }

  async getObject(storageKey: string): Promise<Buffer | null> {
    if (!storageKey) return null;

    if (this.useMinio && this.minioClient) {
      try {
        const stream = await this.minioClient.getObject(this.bucket, storageKey);
        const chunks: Buffer[] = [];
        for await (const chunk of stream) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        return Buffer.concat(chunks);
      } catch {
        return null;
      }
    }

    const fullPath = path.join(this.localDir, storageKey);
    if (!fs.existsSync(fullPath)) return null;
    return fs.readFileSync(fullPath);
  }

  getStorageBackendInfo() {
    return {
      mode: this.useMinio ? 'MINIO' : 'LOCAL_FS',
      bucket: this.useMinio ? this.bucket : undefined,
      localDir: this.useMinio ? undefined : this.localDir,
    };
  }
}
