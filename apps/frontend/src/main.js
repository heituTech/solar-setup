import { createApp } from 'vue';
import ElementPlus from 'element-plus';
import 'element-plus/dist/index.css';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import i18n from './i18n';
import './styles.css';
import { initTagMarquee } from './utils/tag-marquee';
import PcPagination from './components/PcPagination.vue';
import MobileScrollPagination from './components/MobileScrollPagination.vue';

const app = createApp(App);
// 全局共享分页组件：PC 分页与手机端滚动分页统一在任意列表页复用
app.component('PcPagination', PcPagination);
app.component('MobileScrollPagination', MobileScrollPagination);
app.use(createPinia()).use(router).use(i18n).use(ElementPlus);
app.mount('#app');
initTagMarquee();
