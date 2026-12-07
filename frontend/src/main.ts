import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { ElLoading } from 'element-plus';
import 'element-plus/es/components/base/style/css';
import 'element-plus/es/components/message/style/css';
import 'element-plus/es/components/message-box/style/css';
import 'element-plus/es/components/loading/style/css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import {
  ArrowDown,
  Back,
  Download,
  Iphone,
  Plus,
  Search,
  UploadFilled,
} from '@element-plus/icons-vue';
import App from './App.vue';
import router from './router';
import { useThemeStore } from './stores/theme';
import './styles/main.css';

const app = createApp(App);

const USED_ICONS = {
  ArrowDown,
  Back,
  Download,
  Iphone,
  Plus,
  Search,
  UploadFilled,
};
for (const [key, component] of Object.entries(USED_ICONS)) {
  app.component(key, component);
}

const pinia = createPinia();
app.use(ElLoading);
app.use(pinia);
useThemeStore(pinia).init();
app.use(router);
app.mount('#app');
