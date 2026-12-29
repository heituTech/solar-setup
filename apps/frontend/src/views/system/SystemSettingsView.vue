<script setup>
import { onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { get, put } from '@/api/client';
import { t } from '@/i18n';

const router = useRouter();
const loading = ref(false);
const saving = ref(false);
const form = reactive({ margin_rate: 30 });
const meta = reactive({ updated_by_name: '', updated_at: '' });

async function load() {
  loading.value = true;
  try {
    const data = await get('/sales/product-pricing/project-margin-default');
    form.margin_rate = Number(data?.margin_rate ?? 30);
    meta.updated_by_name = data?.updated_by_name || '';
    meta.updated_at = data?.updated_at || '';
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    loading.value = false;
  }
}

async function save() {
  const rate = Number(form.margin_rate);
  if (!Number.isFinite(rate) || rate <= 0 || rate >= 100) {
    ElMessage.warning(t('毛利率需在 0（含）至 100（不含）之间'));
    return;
  }
  saving.value = true;
  try {
    const data = await put('/sales/product-pricing/project-margin-default', { margin_rate: rate });
    form.margin_rate = Number(data?.margin_rate ?? rate);
    meta.updated_at = data?.updated_at || meta.updated_at;
    const affected = Number(data?.affected || 0);
    ElMessage.success(
      affected > 0
        ? t('项目毛利率已保存，已同步更新 {count} 个产品行', { count: affected })
        : t('项目毛利率已保存')
    );
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

function goRetailPricing() {
  router.push('/sales/product-pricing');
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page system-settings-page">
    <div class="page-header">
      <div class="page-title">{{ $t('系统设置') }}</div>
    </div>

    <el-card class="settings-card" shadow="never">
      <template #header>
        <div class="settings-card__header">
          <div class="settings-card__title">{{ $t('毛利率默认设置') }}</div>
          <div class="settings-card__subtitle">{{ $t('项目订单毛利率') }}</div>
        </div>
      </template>

      <el-alert
        type="info"
        :closable="false"
        show-icon
        class="mb12"
        :title="$t('项目毛利率是项目订单与项目报价核算使用的统一默认口径；保存后会同步更新销售状态和价格表中的「项目毛利率」列。项目实际成交报价仍以审批通过的报价单为准。')"
      />

      <el-form label-position="top" class="settings-form" @submit.prevent>
        <el-form-item :label="$t('项目毛利率')" required>
          <div class="rate-input-line">
            <el-input-number
              v-model="form.margin_rate"
              :min="0.01"
              :max="99.99"
              :precision="2"
              controls-position="right"
              class="rate-input"
            />
            <span class="rate-unit">%</span>
          </div>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="saving" @click="save">
            {{ $t('保存项目毛利率') }}
          </el-button>
        </el-form-item>
      </el-form>

      <div v-if="meta.updated_at || meta.updated_by_name" class="settings-meta">
        <span v-if="meta.updated_by_name">{{ $t('最后修改人') }}：{{ meta.updated_by_name }}</span>
        <span v-if="meta.updated_at">{{ $t('修改时间') }}：{{ meta.updated_at }}</span>
      </div>
    </el-card>

    <el-card class="settings-card" shadow="never">
      <template #header>
        <div class="settings-card__header">
          <div class="settings-card__title">{{ $t('零售毛利率') }}</div>
          <div class="settings-card__subtitle">{{ $t('按主材、电气辅材、结构材料分别维护') }}</div>
        </div>
      </template>
      <el-alert
        type="info"
        :closable="false"
        show-icon
        class="mb12"
        :title="$t('门店零售毛利率按物料标签维护默认值，并与零售销售价联动；入口位于「销售管理 → 销售状态和价格 → 零售毛利率默认」。')"
      />
      <el-button @click="goRetailPricing">{{ $t('前往销售状态和价格') }}</el-button>
    </el-card>
  </div>
</template>

<style scoped>
.system-settings-page {
  max-width: 920px;
}
.settings-card {
  margin-bottom: 16px;
  border-color: var(--el-border-color-lighter);
}
.settings-card__header {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.settings-card__title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.settings-card__subtitle {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.settings-form {
  max-width: 420px;
}
.rate-input-line {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 8px;
}
.rate-input {
  width: 220px;
  max-width: 100%;
}
.rate-unit {
  color: var(--el-text-color-secondary);
}
.settings-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.mb12 {
  margin-bottom: 12px;
}
@media (max-width: 768px) {
  .settings-form {
    max-width: none;
  }
  .rate-input {
    width: calc(100% - 40px);
    flex: 1 1 auto;
  }
}
</style>
