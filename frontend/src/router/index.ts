import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import MainLayout from '../layouts/MainLayout.vue';

// 生产级路由懒加载：按页面独立拆包，大幅压低首屏加载体积（适配工厂弱网/移动端工位）
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('../views/LoginView.vue') },
    { path: '/scan/:docNumber', name: 'scan-doc', component: () => import('../views/ScanDocView.vue') },
    {
      path: '/',
      component: MainLayout,
      redirect: '/cockpit',
      children: [
        { path: 'cockpit', name: 'cockpit', component: () => import('../views/CockpitView.vue') },
        { path: 'my-workspace', name: 'my-workspace', component: () => import('../views/EmployeeHomeView.vue') },
        { path: 'dashboard', name: 'dashboard', component: () => import('../views/DashboardViews.vue') },
        { path: 'ledger', name: 'ledger', component: () => import('../views/LedgerView.vue') },
        { path: 'files/:id', name: 'file-detail', component: () => import('../views/FileDetailView.vue') },
        { path: 'templates', name: 'templates', component: () => import('../views/TemplatesView.vue') },
        { path: 'approvals', name: 'approvals', component: () => import('../views/ApprovalsView.vue') },
        { path: 'trainings', name: 'trainings', component: () => import('../views/TrainingsView.vue') },
        { path: 'ai', name: 'ai', component: () => import('../views/AiAssistantView.vue') },
        { path: 'batch-import', name: 'batch-import', component: () => import('../views/BatchImportView.vue') },
        { path: 'audit-logs', name: 'audit-logs', component: () => import('../views/AuditLogsView.vue') },
        { path: 'ops-bot', name: 'ops-bot', component: () => import('../views/OpsBotView.vue') },
        { path: 'admin', name: 'admin', component: () => import('../views/AdminView.vue') },
      ],
    },
  ],
});

router.beforeEach((to) => {
  const auth = useAuthStore();
  // 工位二维码核验页允许扫码免登录直达受控有效性校验
  if (to.path.startsWith('/scan/')) {
    return true;
  }
  if (to.path !== '/login' && !auth.isAuthenticated) {
    return '/login';
  }
  if (to.path === '/login' && auth.isAuthenticated) {
    return auth.isEmployeeOnly ? '/my-workspace' : '/cockpit';
  }
  // 普通员工访问根驾驶舱时自动进入清爽的「我的岗位工作台」
  if (to.path === '/cockpit' && auth.isEmployeeOnly) {
    return '/my-workspace';
  }
  return true;
});

export default router;
