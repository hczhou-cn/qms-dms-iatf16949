import { BadRequestException } from '@nestjs/common';
import * as path from 'path';

export type UploadKind = 'document' | 'image' | 'excel';

const MAX_BYTES: Record<UploadKind, number> = {
  document: 50 * 1024 * 1024, // 50 MB
  image: 10 * 1024 * 1024,    // 10 MB
  excel: 20 * 1024 * 1024,    // 20 MB
};

const ALLOWED_EXTENSIONS: Record<UploadKind, Set<string>> = {
  document: new Set([
    '.pdf',
    '.doc',
    '.docx',
    '.xls',
    '.xlsx',
    '.ppt',
    '.pptx',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.txt',
    '.csv',
  ]),
  image: new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']),
  excel: new Set(['.xlsx', '.xls']),
};

const BLOCKED_EXECUTABLE_SIGNATURES: { name: string; bytes: number[] }[] = [
  { name: 'Windows PE/EXE', bytes: [0x4d, 0x5a] },           // MZ
  { name: 'Linux ELF', bytes: [0x7f, 0x45, 0x4c, 0x46] },    // \x7fELF
  { name: 'macOS Mach-O', bytes: [0xcf, 0xfa, 0xed, 0xfe] },
  { name: 'Shell Script', bytes: [0x23, 0x21] },             // #!
];

/**
 * 生产级上传文件安全校验：体积限制 + 扩展名白名单 + 文件头魔数校验（防伪装可执行脚本/HTML XSS）
 */
export function validateUploadedFile(
  file: Express.Multer.File | undefined,
  kind: UploadKind,
): asserts file is Express.Multer.File {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new BadRequestException('请选择有效的非空文件上传');
  }

  const maxBytes = MAX_BYTES[kind];
  if (file.size > maxBytes || file.buffer.length > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    throw new BadRequestException(`上传文件超过安全体积上限（最大允许 ${mb} MB）`);
  }

  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!ext || !ALLOWED_EXTENSIONS[kind].has(ext)) {
    throw new BadRequestException(
      `不允许上传 "${ext || '未知格式'}" 类型文件，允许格式：${Array.from(ALLOWED_EXTENSIONS[kind]).join(', ')}`,
    );
  }

  // 1. 拦截伪装为文档/图片的可执行二进制与脚本
  for (const sig of BLOCKED_EXECUTABLE_SIGNATURES) {
    if (
      file.buffer.length >= sig.bytes.length &&
      sig.bytes.every((b, idx) => file.buffer[idx] === b)
    ) {
      throw new BadRequestException(`文件安全拦截：检测到禁止上传的可执行文件头 (${sig.name})`);
    }
  }

  // 2. 强校验关键格式的真实魔数
  const head = file.buffer.subarray(0, 16);
  if (ext === '.pdf' && head.subarray(0, 4).toString('ascii') !== '%PDF') {
    throw new BadRequestException('文件安全拦截：扩展名为 .pdf 但内容不符合 PDF 规范');
  }
  if (ext === '.png' && !(head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47)) {
    throw new BadRequestException('文件安全拦截：扩展名为 .png 但内容不符合 PNG 图片头');
  }
  if ((ext === '.jpg' || ext === '.jpeg') && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
    throw new BadRequestException('文件安全拦截：扩展名为 .jpg/.jpeg 但内容不符合 JPEG 图片头');
  }
  if (
    ['.docx', '.xlsx', '.pptx'].includes(ext) &&
    !(head[0] === 0x50 && head[1] === 0x4b)
  ) {
    throw new BadRequestException(`文件安全拦截：扩展名为 ${ext} 但内容不是合法的 Office OpenXML 容器`);
  }
  if (kind === 'image') {
    const previewAscii = head.toString('utf8').trimStart().toLowerCase();
    if (previewAscii.startsWith('<svg') || previewAscii.startsWith('<html') || previewAscii.startsWith('<!doctype')) {
      throw new BadRequestException('文件安全拦截：禁止上传含脚本风险的 SVG/HTML 文件');
    }
  }
}

export function createMulterOptions(kind: UploadKind) {
  return {
    limits: {
      fileSize: MAX_BYTES[kind],
      files: 1,
    },
  };
}
