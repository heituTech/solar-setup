import { createApp } from 'vue';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import i18n from './i18n';
import './styles.css';
import { initTagMarquee } from './utils/tag-marquee';

const app = createApp(App);
app.use(createPinia()).use(router).use(i18n).use(ElementPlus);
app.mount('#app');
initTagMarquee();
