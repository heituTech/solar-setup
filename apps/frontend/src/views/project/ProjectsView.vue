<script setup>
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { get } from '@/api/client';
import { t } from '@/i18n';
import { money, STAGE_LABEL, STAGE_TYPE } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';

const router = useRouter();
const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '' });

const STAGES = computed(() => Object.entries(STAGE_LABEL).map(([value, label]) => ({ value, label: t(label) })));

function fetchPage({ page, page_size }) {
  return get(`/project/projects?page=${page}&page_size=${page_size}&keyword=${encodeURIComponent(filters.keyword)}&status=${filters.status}`);
}

function load() { tableRef.value?.reload(); }
</script>

<template>
  <div class="page">
    <div class="page-header"><div class="page-title">{{ $t('项目工单') }}</div></div>
    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('项目编号 / 客户 / 电话')" clearable style="width:240px" @keyup.enter="load" />
      <el-select v-model="filters.status" :placeholder="$t('阶段')" clearable style="width:160px" @change="load">
        <el-option v-for="item in STAGES" :key="item.value" :label="item.label" :value="item.value" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)" @row-click="(row) => router.push(`/projects/${row.id}`)">
      <el-table-column prop="project_no" :label="$t('项目编号')" width="160" />
      <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" />
      <el-table-column prop="customer_address" :label="$t('安装地址')" min-width="180" show-overflow-tooltip />
      <el-table-column :label="$t('阶段')" width="130">
        <template #default="{ row }"><el-tag size="small" :type="STAGE_TYPE[row.status]">{{ $t(STAGE_LABEL[row.status] || row.status) }}</el-tag></template>
      </el-table-column>
      <el-table-column prop="surveyor_name" :label="$t('勘测工程师')" width="120" />
      <el-table-column prop="captain_name" :label="$t('施工队长')" width="110" />
      <el-table-column :label="$t('合同金额')" width="130" align="right">
        <template #default="{ row }">{{ money(row.contract_amount) }}</template>
      </el-table-column>
      <el-table-column prop="store_name" :label="$t('门店')" width="130" />
      <el-table-column :label="$t('操作')" width="90" fixed="right">
        <template #default="{ row }">
          <el-button size="small" text type="primary" @click.stop="router.push(`/projects/${row.id}`)">{{ $t('详情') }}</el-button>
        </template>
      </el-table-column>
    </ScrollTable>
  </div>
</template>
