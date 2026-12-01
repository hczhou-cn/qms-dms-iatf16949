import * as crypto from 'crypto';
import { diffLines } from 'diff';

export function sha256(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function hmacSha256(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function verifyHmacSignature(
  payload: string,
  signature: string,
  secret: string,
): boolean {
  if (!signature || !secret) return false;
  const expected = hmacSha256(payload, secret);
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected, 'hex'),
      Buffer.from(signature.replace(/^sha256=/, ''), 'hex'),
    );
  } catch {
    return false;
  }
}

export function generateApprovalSignatureHash(params: {
  fileId: string;
  docNumber: string;
  versionNo: string;
  approverId: string;
  approverName: string;
  externalApprovalNo: string;
  decision: string;
  decidedAtIso: string;
}): string {
  const canonical = [
    params.fileId,
    params.docNumber,
    params.versionNo,
    params.approverId,
    params.approverName,
    params.externalApprovalNo,
    params.decision,
    params.decidedAtIso,
  ].join('|');
  return `SIG-${sha256(canonical).slice(0, 32).toUpperCase()}`;
}

export interface DiffChangeItem {
  type: 'added' | 'removed' | 'unchanged';
  value: string;
  lineCount: number;
}

export function computeStructuredDiff(oldText: string, newText: string): {
  changes: DiffChangeItem[];
  addedLines: number;
  removedLines: number;
  unchangedLines: number;
} {
  const raw = diffLines(oldText || '', newText || '');
  let addedLines = 0;
  let removedLines = 0;
  let unchangedLines = 0;

  const changes: DiffChangeItem[] = raw.map((part) => {
    const count = part.count || part.value.split('\n').filter(Boolean).length;
    if (part.added) {
      addedLines += count;
      return { type: 'added', value: part.value, lineCount: count };
    }
    if (part.removed) {
      removedLines += count;
      return { type: 'removed', value: part.value, lineCount: count };
    }
    unchangedLines += count;
    return { type: 'unchanged', value: part.value, lineCount: count };
  });

  return { changes, addedLines, removedLines, unchangedLines };
}

/**
 * 中英文混合 N-gram + 词袋分词，用于本地向量化与余弦相似度计算（支持无外部API离线运行）
 */
export function tokenizeForVector(text: string): string[] {
  if (!text) return [];
  const normalized = text
    .toLowerCase()
    .replace(/[^\u4e00-\u9fa5a-z0-9]/g, ' ')
    .trim();

  const tokens: string[] = [];
  // 英文/数字词项
  const latinWords = normalized.match(/[a-z0-9]{2,}/g) || [];
  tokens.push(...latinWords);

  // 中文二元组 (bigrams) 捕获语义片段
  const cjkBlocks = normalized.match(/[\u4e00-\u9fa5]+/g) || [];
  for (const block of cjkBlocks) {
    if (block.length === 1) {
      tokens.push(block);
    } else {
      for (let i = 0; i < block.length - 1; i++) {
        tokens.push(block.slice(i, i + 2));
      }
    }
  }
  return tokens;
}

export function buildTermFrequency(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const t of tokens) {
    tf.set(t, (tf.get(t) || 0) + 1);
  }
  return tf;
}

export function cosineSimilarity(textA: string, textB: string): number {
  const tfA = buildTermFrequency(tokenizeForVector(textA));
  const tfB = buildTermFrequency(tokenizeForVector(textB));
  if (tfA.size === 0 || tfB.size === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [term, valA] of tfA.entries()) {
    normA += valA * valA;
    const valB = tfB.get(term);
    if (valB) dot += valA * valB;
  }
  for (const valB of tfB.values()) {
    normB += valB * valB;
  }

  if (normA === 0 || normB === 0) return 0;
  return Number((dot / (Math.sqrt(normA) * Math.sqrt(normB))).toFixed(4));
}

export function incrementVersion(currentVersion?: string): string {
  if (!currentVersion) return 'V1.0';
  const match = currentVersion.match(/^V?(\d+)\.(\d+)$/i);
  if (!match) return `${currentVersion}.1`;
  const major = parseInt(match[1], 10);
  return `V${major + 1}.0`;
}

const SECRET_PREFIX = 'enc:v1:';

function deriveAesKey(): Buffer {
  const raw =
    process.env.SETTINGS_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'qms-dms-production-key-change-me-2026';
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

/**
 * AES-256-GCM 静态密钥加密（用于数据库中存储的 API Key / Webhook Secret 等敏感凭据）
 */
export function encryptSecret(plaintext: string): string {
  const val = String(plaintext || '').trim();
  if (!val) return '';
  if (val.startsWith(SECRET_PREFIX)) return val;
  const key = deriveAesKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(val, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${SECRET_PREFIX}${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(stored?: string | null): string {
  const val = String(stored || '').trim();
  if (!val) return '';
  if (!val.startsWith(SECRET_PREFIX)) return val; // 兼容历史未加密明文平滑迁移
  try {
    const body = val.slice(SECRET_PREFIX.length);
    const [ivB64, tagB64, encB64] = body.split('.');
    if (!ivB64 || !tagB64 || !encB64) return '';
    const key = deriveAesKey();
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(ivB64, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}
