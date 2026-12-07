import axios from 'axios';
import { ElMessage } from 'element-plus';

export const api = axios.create({
  baseURL: '/api',
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('qms_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res.data,
  (err) => {
    const data = err?.response?.data;
    const msg =
      (Array.isArray(data?.message) ? data.message.join('；') : data?.message) ||
      err.message ||
      '请求失败';
    if (err?.response?.status === 401) {
      localStorage.removeItem('qms_token');
      localStorage.removeItem('qms_user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    } else {
      ElMessage.error(msg);
    }
    return Promise.reject(err);
  },
);

export async function downloadBlob(url: string, fallbackFileName: string) {
  const token = localStorage.getItem('qms_token');
  try {
    const res = await axios.get(`/api${url}`, {
      responseType: 'blob',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const contentType = String(res.headers?.['content-type'] || '');
    if (contentType.includes('application/json')) {
      const text = await (res.data as Blob).text().catch(() => '');
      try {
        const parsed = JSON.parse(text);
        ElMessage.error(parsed?.message || '文件下载失败');
      } catch {
        ElMessage.error('文件下载失败');
      }
      return;
    }
    const blobUrl = URL.createObjectURL(res.data);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = fallbackFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(blobUrl);
  } catch (err: any) {
    const status = err?.response?.status;
    if (status === 401) {
      localStorage.removeItem('qms_token');
      localStorage.removeItem('qms_user');
      ElMessage.warning('登录态已失效，请重新登录');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
      return;
    }
    let msg = err?.message || '文件下载失败';
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed?.message) {
          msg = Array.isArray(parsed.message) ? parsed.message.join('；') : parsed.message;
        }
      } catch {
        // keep fallback message
      }
    }
    ElMessage.error(msg);
    throw err;
  }
}

export const CATEGORY_LABELS: Record<string, string> = {
  QM: '质量手册',
  QP: '程序文件',
  WI: '作业指导书',
  FM: '表单记录',
  EX: '外来文件',
};

export const STATUS_LABELS: Record<string, string> = {
  DRAFT: '草稿',
  IN_REVIEW: '评审中',
  APPROVED: '已批准',
  EFFECTIVE: '已生效',
  OBSOLETE: '已作废',
};

export const STATUS_TAG_TYPE: Record<string, string> = {
  DRAFT: 'info',
  IN_REVIEW: 'warning',
  APPROVED: 'primary',
  EFFECTIVE: 'success',
  OBSOLETE: 'danger',
};

export const CONFIDENTIALITY_LABELS: Record<string, string> = {
  PUBLIC: '公开',
  INTERNAL: '内部受控',
  CONFIDENTIAL: '机密（禁公有云AI）',
  CUSTOMER_DRAWING: '客户图纸（禁公有云AI）',
  IATF_SPECIAL: 'IATF特殊特性（禁公有云AI）',
};

export const TRAINING_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: '未参加',
  READ: '已读',
  PENDING_EXAM: '待考核',
  PASSED: '已通过',
};
