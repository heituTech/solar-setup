<script setup>
import { reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';

const tableRef = ref(null);
const filters = reactive({ unread: '' });

function fetchPage({ page, page_size }) {
  return get(`/notifications?page=${page}&page_size=${page_size}&unread=${filters.unread}`);
}

function load() { tableRef.value?.reload(); }
async function markRead(row) {
  try {
    await post(`/notifications/${row.id}/read`);
    await load();
  } catch (error) { ElMessage.error(error.message); }
}
async function markAll() {
  try {
    await post('/notifications/read-all');
    ElMessage.success(t('已全部标记为已读'));
    await load();
  } catch (error) { ElMessage.error(error.message); }
}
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
      <el-table-column prop="title" :label="$t('标题')" min-width="200" />
      <el-table-column prop="content" :label="$t('内容')" min-width="320" />
      <el-table-column prop="type" :label="$t('类型')" width="100" />
      <el-table-column prop="created_at" :label="$t('时间')" width="170" />
      <el-table-column :label="$t('操作')" width="100" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button v-if="!row.is_read" size="small" text type="primary" @click="markRead(row)">{{ $t('标为已读') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>
  </div>
</template>
