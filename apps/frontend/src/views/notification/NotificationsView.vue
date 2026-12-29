<script setup>
import { inject, onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const tableRef = ref(null);
const filters = reactive({ unread: '' });
const extendingId = ref(null);
// 由布局注入：标记已读后同步刷新右上角未读数
const refreshUnread = inject('refreshUnread', () => {});

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, unread: filters.unread });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/notifications?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }
async function markRead(row) {
  try {
    await post(`/notifications/${row.id}/read`);
    await Promise.all([load(), refreshUnread()]);
  } catch (error) { ElMessage.error(error.message); }
}
async function markAll() {
  try {
    await post('/notifications/read-all');
    ElMessage.success(t('已全部标记为已读'));
    await Promise.all([load(), refreshUnread()]);
  } catch (error) { ElMessage.error(t(error.message) || error.message); }
}

function isExtensionNotification(row) {
  return row.biz_type === 'order_simulation_extension' && Number(row.biz_id) > 0;
}

async function extendSimulation(row) {
  if (!isExtensionNotification(row) || extendingId.value) return;
  extendingId.value = row.id;
  try {
    await post(`/order-simulator/simulations/${row.biz_id}/extend`, { notification_id: row.id });
    ElMessage.success(t('已延长保存期限 7 天'));
    await Promise.all([load(), refreshUnread()]);
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('操作失败'));
  } finally {
    extendingId.value = null;
  }
}
// 进入消息中心时校正一次未读数（可能在其他端已读）
onMounted(refreshUnread);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('消息中心') }}</div>
      <el-button @click="markAll">{{ $t('全部已读') }}</el-button>
    </div>
    <div class="filters">
      <el-radio-group v-model="filters.unread" @change="load">
        <el-radio-button value="">{{ $t('全部') }}</el-radio-button>
        <el-radio-button value="1">{{ $t('未读') }}</el-radio-button>
      </el-radio-group>
    </div>
    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column label="" width="60">
        <template #default="{ row }"><el-badge is-dot :hidden="Boolean(row.is_read)" /></template>
      </el-table-column>
      <el-table-column prop="title" :label="$t('标题')" min-width="200" sortable="custom" />
      <el-table-column prop="content" :label="$t('内容')" min-width="320" />
      <el-table-column prop="type" :label="$t('类型')" width="110" sortable="custom" />
      <el-table-column prop="created_at" :label="$t('时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="220" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <div class="notification-actions">
            <el-button
              v-if="isExtensionNotification(row)"
              size="small"
              text
              type="success"
              :loading="extendingId === row.id"
              @click="extendSimulation(row)"
            >{{ $t('延长 7 天') }}</el-button>
            <el-button v-if="!row.is_read" size="small" text type="primary" @click="markRead(row)">{{ $t('标为已读') }}</el-button>
          </div>
        </template>
      </el-table-column>
    </ScrollTable>
  </div>
</template>

<style scoped>
.notification-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  align-items: center;
}
@media (max-width: 768px) {
  .notification-actions {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
