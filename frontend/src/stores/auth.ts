import { defineStore } from 'pinia';
import { api } from '../api/client';

export interface UserInfo {
  id: string;
  username: string;
  displayName: string;
  wecomUserId?: string;
  department: string;
  jobTitle?: string;
  roles: string[];
  authorizedSiteCodes?: string[] | null;
  mustChangePassword?: boolean;
}

export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: localStorage.getItem('qms_token') || '',
    user: JSON.parse(localStorage.getItem('qms_user') || 'null') as UserInfo | null,
  }),
  getters: {
    isAuthenticated: (state) => Boolean(state.token && state.user),
    isEmployeeOnly: (state) =>
      Boolean(state.user && state.user.roles.length === 1 && state.user.roles[0] === 'EMPLOYEE'),
    isAuditorOnly: (state) =>
      Boolean(
        state.user &&
          state.user.roles.includes('AUDITOR') &&
          !state.user.roles.includes('ADMIN') &&
          !state.user.roles.includes('DOC_CONTROLLER'),
      ),
    canManageDocs: (state) =>
      Boolean(
        state.user?.roles.some((r) =>
          ['ADMIN', 'DOC_CONTROLLER', 'QUALITY_MANAGER', 'DEPT_MANAGER'].includes(r),
        ),
      ),
    isAdminOrDcc: (state) =>
      Boolean(state.user?.roles.some((r) => ['ADMIN', 'DOC_CONTROLLER'].includes(r))),
  },
  actions: {
    setAuth(token: string, user: UserInfo) {
      this.token = token;
      this.user = user;
      localStorage.setItem('qms_token', token);
      localStorage.setItem('qms_user', JSON.stringify(user));
    },
    async loginPassword(username: string, password: string) {
      const data: any = await api.post('/auth/login', { username, password });
      this.setAuth(data.accessToken, data.user);
      return data;
    },
    async loginWecomDemo(mockWecomUserId: string) {
      const data: any = await api.post('/auth/wecom/callback', {
        code: 'wecom_qr_demo',
        mockWecomUserId,
      });
      this.setAuth(data.accessToken, data.user);
      return data;
    },
    async changePassword(oldPassword: string, newPassword: string) {
      const data: any = await api.post('/auth/change-password', { oldPassword, newPassword });
      if (data?.accessToken && data?.user) {
        this.setAuth(data.accessToken, data.user);
      }
      return data;
    },
    logout() {
      if (this.token) {
        api.post('/auth/logout').catch(() => {});
      }
      this.token = '';
      this.user = null;
      localStorage.removeItem('qms_token');
      localStorage.removeItem('qms_user');
    },
  },
});
