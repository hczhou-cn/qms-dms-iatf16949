<template>
  <div class="login-page">
    <div class="login-card">
      <div class="login-left">
        <div class="badge">ISO 9001 &amp; IATF 16949 合规文控</div>
        <h1>质量体系文件文控系统</h1>
        <p class="desc">
          面向 100–200 人制造企业的轻量化受控文件全生命周期平台，支持 100% 站内 A4 受控富文本编辑、企业微信组织同步与外部审批流无缝对接。
        </p>
        <ul class="feature-list">
          <li>严格状态机受控台账：草稿 → 评审中 → 已批准 → 已生效 → 修订/作废</li>
          <li>一人一版隔离红线：普通员工只看唯一有效版，批准人不能是起草人</li>
          <li>不可篡改 SHA-256 哈希链审计追踪，外审一键导出 ZIP 证据包</li>
          <li>密级隔离 AI 助手：客户图纸/IATF 特殊特性严禁外发公有云</li>
        </ul>
      </div>

      <div class="login-right">
        <el-tabs v-model="activeTab" stretch>
          <el-tab-pane label="企业微信扫码登录" name="wecom">
            <div class="wecom-box">
              <div class="qr-placeholder">
                <el-icon :size="52" color="#07c160"><Iphone /></el-icon>
                <div style="font-weight: 600; margin-top: 8px">企业微信扫码授权</div>
                <div style="font-size: 12px; color: #64748b; margin-top: 4px">
                  {{ qrConfig?.configured ? '已接入企业微信 OAuth' : '私有化演示模式（配置 WECOM_CORP_ID 后自动切换真实二维码）' }}
                </div>
                <a
                  v-if="qrConfig?.qrUrl"
                  :href="qrConfig.qrUrl"
                  class="el-button el-button--success"
                  style="margin-top: 14px; text-decoration: none"
                >前往企业微信扫码</a>
              </div>

              <template v-if="enableDemoSwitch && demoAccounts.length">
                <div class="demo-role-title">快速模拟企微扫码身份体验（演示模式，可在后台基本参数中关闭）：</div>
                <div class="role-grid">
                  <el-button
                    v-for="acc in demoAccounts"
                    :key="acc.username"
                    size="small"
                    plain
                    @click="loginAsWecom(acc.wecomUserId)"
                  >
                    {{ acc.displayName }}
                  </el-button>
                </div>
              </template>
              <div v-else class="demo-role-title" style="text-align: center; color: #64748b">
                当前为生产安全模式（演示快捷切换已关闭），请使用企业微信扫码或「账号密码登录」。
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane label="账号密码登录" name="password">
            <el-form :model="form" label-position="top" style="margin-top: 12px" @submit.prevent="onPasswordLogin">
              <el-form-item label="用户名">
                <el-input v-model="form.username" placeholder="如 dcc_li / qm_wang / auditor_zhou / emp_liu" />
              </el-form-item>
              <el-form-item label="密码">
                <el-input v-model="form.password" type="password" show-password placeholder="默认演示密码 Qms@2026" />
              </el-form-item>
              <el-button type="primary" native-type="submit" :loading="loading" style="width: 100%; margin-top: 8px">
                登录文控系统
              </el-button>
            </el-form>
          </el-tab-pane>
        </el-tabs>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api } from '../api/client';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const auth = useAuthStore();

const activeTab = ref('wecom');
const loading = ref(false);
const qrConfig = ref<any>(null);
const demoAccounts = ref<any[]>([]);
const enableDemoSwitch = ref(true);
const form = reactive({ username: 'dcc_li', password: 'Qms@2026' });

onMounted(async () => {
  try {
    const [cfg, accs, pubCfg]: any[] = await Promise.all([
      api.get('/auth/wecom/qr-config'),
      api.get('/auth/demo-accounts'),
      api.get('/settings/public').catch(() => ({ enableDemoRoleSwitch: true })),
    ]);
    qrConfig.value = cfg;
    demoAccounts.value = accs as any[];
    enableDemoSwitch.value = pubCfg?.enableDemoRoleSwitch !== false;
    if (!enableDemoSwitch.value && !cfg?.configured) {
      activeTab.value = 'password';
    }
  } catch {
    // ignore
  }
});

async function loginAsWecom(wecomUserId: string) {
  loading.value = true;
  try {
    await auth.loginWecomDemo(wecomUserId);
    ElMessage.success(`企业微信认证成功，欢迎 ${auth.user?.displayName}`);
    router.push(auth.isEmployeeOnly ? '/my-workspace' : '/cockpit');
  } finally {
    loading.value = false;
  }
}

async function onPasswordLogin() {
  loading.value = true;
  try {
    await auth.loginPassword(form.username, form.password);
    ElMessage.success(`欢迎回来，${auth.user?.displayName}`);
    router.push(auth.isEmployeeOnly ? '/my-workspace' : '/cockpit');
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login-page {
  min-height: 100vh;
  background: linear-gradient(135deg, #0f172a 0%, #1e3a8a 60%, #1d4ed8 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.login-card {
  width: 960px;
  max-width: 100%;
  background: #ffffff;
  border-radius: 16px;
  overflow: hidden;
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
}
.login-left {
  background: linear-gradient(160deg, #0f172a 0%, #1e293b 100%);
  color: #f8fafc;
  padding: 40px 36px;
}
.badge {
  display: inline-block;
  background: rgba(59, 130, 246, 0.25);
  color: #93c5fd;
  padding: 4px 12px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 600;
  margin-bottom: 16px;
}
.login-left h1 {
  margin: 0 0 12px;
  font-size: 28px;
}
.desc {
  color: #cbd5e1;
  font-size: 14px;
  line-height: 1.7;
}
.feature-list {
  margin-top: 24px;
  padding-left: 18px;
  color: #e2e8f0;
  font-size: 13px;
  line-height: 2;
}
.login-right {
  padding: 32px 32px;
}
.wecom-box {
  margin-top: 10px;
}
.qr-placeholder {
  border: 1px dashed #cbd5e1;
  border-radius: 10px;
  padding: 22px;
  text-align: center;
  background: #f8fafc;
}
.demo-role-title {
  margin-top: 18px;
  margin-bottom: 10px;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}
.role-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.role-grid .el-button {
  margin-left: 0 !important;
  justify-content: flex-start;
}
</style>
