<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('门店月度目标') }}</div>
      <div v-if="!isClerk" class="header-actions">
        <MarqueeButton @click="exportCsv">{{ $t('导出报表') }}</MarqueeButton>
        <MarqueeButton type="primary" @click="openCreate">+ {{ $t('新增月度目标') }}</MarqueeButton>
      </div>
    </div>

    <el-tabs v-model="activeTab" type="border-card" @tab-change="onTabChange">
      <el-tab-pane :label="$t('月度目标')" name="targets">
        <div class="filters">
          <el-date-picker
            v-model="filters.year_month" type="month" value-format="YYYY-MM"
            :placeholder="$t('年月')" style="width:150px" @change="load"
          />
          <el-select
            v-if="auth.isAdmin" v-model="filters.store_id" clearable
            :placeholder="$t('门店')" style="width:180px" @change="load"
          >
            <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
          <el-button @click="load">{{ $t('查询') }}</el-button>
        </div>

        <!-- 主口径：个人销售金额目标（USD，默认 3000）与门店金额汇总 -->
        <div v-if="summary" class="amount-hero">
          <template v-if="isClerk">
            <div class="amount-card">
              <div class="amount-card__head">
                <span class="amount-card__title">{{ $t('门店销售金额目标（只读）') }}</span>
                <el-tag size="small" type="info">{{ clerkStore?.store_name || summary.store_name || '-' }}</el-tag>
              </div>
              <template v-if="clerkStore">
                <div class="amount-card__value">{{ fmtUsd(clerkStoreTarget) }}</div>
                <div class="amount-card__line">
                  <span class="muted">{{ $t('实际成交额') }}</span><b>{{ fmtUsd(clerkStoreActual) }}</b>
                  <span class="muted amount-gap">{{ $t('达成率') }}</span>
                  <el-tag size="small" :type="rateType(clerkStoreRate)">{{ fmt(clerkStoreRate) }}%</el-tag>
                </div>
                <div v-if="clerkStoreReward" class="amount-card__line">
                  <el-tag size="small" :type="clerkStoreReward.type">{{ $t('门店绩效') }}：{{ clerkStoreReward.text }}</el-tag>
                  <span v-if="clerkStoreReward.reason" class="amount-reason muted">{{ clerkStoreReward.reason }}</span>
                </div>
              </template>
              <div v-else class="muted amount-empty">{{ $t('暂无门店汇总数据') }}</div>
            </div>
            <div class="amount-card amount-card--primary">
              <div class="amount-card__head">
                <span class="amount-card__title">{{ $t('我的个人销售金额目标（USD）') }}</span>
                <el-tag size="small" :type="sourceTagType(mySource)">{{ sourceText(mySource, summary.carried_from_month) }}</el-tag>
              </div>
              <div class="amount-card__value">{{ fmtUsd(myAmountTarget) }}</div>
              <div class="amount-card__line">
                <span class="muted">{{ $t('实际成交额') }}</span><b>{{ fmtUsd(myAmountActual) }}</b>
                <span class="muted amount-gap">{{ $t('达成率') }}</span>
                <el-tag size="small" :type="rateType(myAmountRate)">{{ fmt(myAmountRate) }}%</el-tag>
              </div>
              <div class="amount-card__line">
                <el-tag size="small" :type="assessmentModeTagType(summary.assessment_mode)">
                  {{ assessmentModeLabel(summary.assessment_mode) }}
                </el-tag>
                <el-tag v-if="myReward" size="small" :type="myReward.type">{{ $t('绩效资格') }}：{{ myReward.text }}</el-tag>
              </div>
              <div v-if="myReward?.reason" class="amount-reason muted">{{ myReward.reason }}</div>
            </div>
          </template>

          <template v-else>
            <div class="amount-card amount-card--store">
              <div class="amount-card__head">
                <span class="amount-card__title">{{ $t('门店销售金额目标（USD）') }}</span>
                <el-tag size="small" :type="amountMode === 'rollup' ? 'success' : 'warning'">
                  {{ amountMode === 'rollup' ? $t('按个人指标汇总') : $t('历史手工模式') }}
                </el-tag>
                <el-tag v-if="storeReward" size="small" :type="storeReward.type">
                  {{ $t('门店绩效') }}：{{ storeReward.text }}
                </el-tag>
              </div>
              <div class="amount-card__value">{{ fmtUsd(storeAmountTarget) }}</div>
              <div class="amount-card__line">
                <span class="muted">{{ $t('实际成交额') }}</span><b>{{ fmtUsd(storeAmountActual) }}</b>
                <span class="muted amount-gap">{{ $t('达成率') }}</span>
                <el-tag size="small" :type="rateType(storeAmountRate)">{{ fmt(storeAmountRate) }}%</el-tag>
              </div>
              <div v-if="amountMode === 'rollup'" class="rollup-box">
                <div class="rollup-formula">
                  {{ $t('门店目标 = 纳入汇总成员个人指标之和') }}：
                  <span class="rollup-sum">{{ rollupFormula || '0' }}</span>
                </div>
                <div class="rollup-members">
                  <el-tag
                    v-for="m in rollupMembers" :key="m.user_id" size="small"
                    :type="m.include_in_store_total === false ? 'info' : ''"
                    class="rollup-chip"
                  >
                    {{ m.user_name }} {{ fmtUsd(m.sales_amount_target) }}
                    <span v-if="m.include_in_store_total === false">（{{ $t('不计入') }}）</span>
                  </el-tag>
                  <span v-if="!rollupMembers.length" class="muted">{{ $t('暂无成员指标') }}</span>
                </div>
              </div>
              <div v-else class="legacy-box">
                <el-alert
                  type="warning" :closable="false" show-icon
                  :title="$t('该月份为历史手工维护的门店金额目标，保留原值；可切换为按个人指标自动汇总。')"
                />
                <div class="legacy-actions">
                  <el-button
                    v-if="auth.isManager" size="small" type="primary" plain
                    :loading="switchingMode" @click="switchToRollup"
                  >{{ $t('切换为按个人汇总') }}</el-button>
                  <span class="muted legacy-hint">{{ $t('切换后金额由个人指标求和；汇总模式下门店金额只读，不能直接写入。') }}</span>
                </div>
              </div>
              <div v-if="storeReward?.reason" class="amount-reason muted">{{ storeReward.reason }}</div>
            </div>
          </template>
        </div>

        <!-- 目标完成情况：店员仅看本人，店长/管理员看门店整体与店员明细 -->
        <div v-if="summary" class="summary-panel">
          <div class="summary-title">
            {{ isClerk ? $t('我的销售目标') : $t('本店整体目标') }}
            <span class="muted">{{ summary.store_name }} · {{ summary.year_month }}</span>
          </div>
          <el-alert
            v-if="!summary.has_target"
            :title="$t('本月尚未设置目标')"
            type="info" :closable="false" show-icon
          />
          <div class="summary-grid">
            <div v-for="card in (isClerk ? SUMMARY_METRICS : STORE_SUMMARY_METRICS)" :key="card.key" class="summary-card">
              <div class="summary-label">{{ $t(card.label) }}</div>
              <div class="summary-line"><span class="muted">{{ $t('目标') }}</span> {{ fmtMetric(summary.effective_target[card.key], card.key) }}</div>
              <div class="summary-line"><span class="muted">{{ $t('实际') }}</span> {{ fmtMetric(summary.actual[card.key], card.key) }}</div>
              <el-tag size="small" :type="rateType(summary.achievement[card.key])">
                {{ fmt(summary.achievement[card.key]) }}%
              </el-tag>
            </div>
          </div>

          <!-- 漏斗质量比率：只做诊断参考，不参与提成/PIP 达成计算 -->
          <div class="block-title funnel-rates-title">{{ $t('漏斗质量指标（参考）') }}</div>
          <div class="summary-grid">
            <div class="summary-card">
              <div class="summary-label">{{ $t('线索→商机率') }}</div>
              <div class="card-value">{{ fmt(summary.actual.lead_to_prospect_rate) }}%</div>
              <div class="muted funnel-rate-hint">
                {{ $t('当月转商机 {a} / 新增线索 {b}', { a: summary.actual.lead_to_prospect_count || 0, b: summary.actual.new_lead_count || 0 }) }}
              </div>
            </div>
            <div class="summary-card">
              <div class="summary-label">{{ $t('商机赢单率') }}</div>
              <div class="card-value">{{ fmt(summary.actual.prospect_win_rate) }}%</div>
              <div class="muted funnel-rate-hint">
                {{ $t('当月赢单 {won} /（赢单 {won} + 流失 {lost}）', { won: summary.actual.prospect_deal_count || 0, lost: summary.actual.prospect_lost || 0 }) }}
              </div>
            </div>
            <div class="summary-card">
              <div class="summary-label">{{ $t('同期群线索转化率') }}</div>
              <div class="card-value">{{ fmt(summary.actual.lead_cohort_conversion_rate) }}%</div>
              <div class="muted funnel-rate-hint">
                {{ $t('本月新建线索已转商机 {a}/{b}', { a: summary.actual.lead_cohort_converted || 0, b: summary.actual.lead_cohort_total || 0 }) }}
              </div>
            </div>
            <div class="summary-card">
              <div class="summary-label">{{ $t('客均成交当量') }}</div>
              <div class="card-value">{{ fmt(summary.actual.avg_deal_equivalent_per_customer) }}</div>
              <div class="muted funnel-rate-hint">{{ $t('成交当量 ÷ 新增客户当量') }}</div>
            </div>
          </div>

          <!-- 销售提成：个人按订单营收拆分（提供人 + 跟进人），团队提成月度达标后由在职店员平分 -->
          <div class="commission-block">
            <div class="block-title">{{ $t('销售提成') }}</div>
            <div v-if="isClerk" class="summary-grid">
              <div class="summary-card">
                <div class="summary-label">{{ $t('个人成交额') }}</div>
                <div class="card-value">{{ fmt(summary.commission?.deal_amount) }}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">{{ $t('个人提成（{rate}%）', { rate: fmtRate(summary.commission?.personal_rate) }) }}</div>
                <div class="card-value">{{ fmt(summary.commission?.personal_commission) }}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">{{ $t('团队提成（{rate}% 平分）', { rate: fmtRate(summary.commission?.team_rate) }) }}</div>
                <div class="card-value">{{ fmt(summary.commission?.team_bonus) }}</div>
                <el-tag size="small" :type="summary.commission?.team_achieved ? 'success' : 'info'">
                  {{ $t(summary.commission?.team_achieved ? '已达标发放' : '未达标不发放') }}
                </el-tag>
              </div>
              <div class="summary-card">
                <div class="summary-label">{{ $t('提成合计') }}</div>
                <div class="card-value">{{ fmt(summary.commission?.total) }}</div>
              </div>
            </div>
            <div v-else class="summary-grid">
              <div class="summary-card">
                <div class="summary-label">{{ $t('门店当月成交额') }}</div>
                <div class="card-value">{{ fmt(summary.commission?.store_deal_amount) }}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">{{ $t('团队提成池（{rate}%）', { rate: fmtRate(summary.commission?.team_rate) }) }}</div>
                <div class="card-value">{{ fmt(summary.commission?.team_pool) }}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">{{ $t('达标状态') }}</div>
                <div class="card-value">{{ fmt(summary.commission?.team_payable) }}</div>
                <el-tag size="small" :type="summary.commission?.team_achieved ? 'success' : 'info'">
                  {{ $t(summary.commission?.team_achieved ? '已达标发放' : '未达标不发放') }}
                </el-tag>
              </div>
              <div class="summary-card">
                <div class="summary-label">{{ $t('参与平分销售') }}</div>
                <div class="card-value">{{ summary.commission?.team_member_count || 0 }}</div>
              </div>
              <div class="summary-card">
                <div class="summary-label">{{ $t('每人团队提成') }}</div>
                <div class="card-value">{{ fmt(summary.commission?.team_bonus_each) }}</div>
              </div>
            </div>
            <div class="muted">
              {{ $t('个人提成总额按订单营收 {personal}% 计提：线索提供人 {provider}% + 跟进成交人 {owner}%，同一人成交全额领取；门店团队提成 {team}% 需当月成交金额达成目标后由在职销售店员平分；线索移交、分润、退单扣减与抢单仲裁规则统一适用。', { personal: fmtRate(summary.commission?.personal_rate), provider: providerShareOf(summary.commission), owner: ownerShareOf(summary.commission), team: fmtRate(summary.commission?.team_rate) }) }}
            </div>
          </div>

          <div v-if="!isClerk" class="members-block">
            <div class="block-title">{{ $t('店员目标') }}</div>
            <el-table :data="summary.members || []" size="small" border>
              <el-table-column prop="user_name" :label="$t('店员')" min-width="110" fixed="left" />
              <el-table-column :label="$t('个人金额目标(USD)')" min-width="170">
                <template #default="{ row }">
                  <div class="amount-cell">
                    <b>{{ fmtUsd(row.sales_amount_target ?? DEFAULT_AMOUNT) }}</b>
                    <el-tag size="small" :type="sourceTagType(row.target_source)">
                      {{ sourceText(row.target_source, row.carried_from_month) }}
                    </el-tag>
                  </div>
                  <div class="amount-cell__sub">
                    <el-tag size="small" :type="assessmentModeTagType(row.assessment_mode)" effect="plain">
                      {{ assessmentModeLabel(row.assessment_mode) }}
                    </el-tag>
                    <el-tag v-if="row.pending_change" size="small" type="warning" effect="plain">
                      {{ $t('审批中') }}
                    </el-tag>
                    <el-tooltip
                      v-if="memberReward(row)" :content="memberReward(row).reason || ''"
                      :disabled="!memberReward(row).reason" placement="top"
                    >
                      <el-tag size="small" :type="memberReward(row).type">{{ memberReward(row).text }}</el-tag>
                    </el-tooltip>
                  </div>
                </template>
              </el-table-column>
              <el-table-column
                v-for="card in SUMMARY_METRICS" :key="card.key"
                :label="$t(card.label)" min-width="170"
              >
                <template #default="{ row }">
                  <div class="metric">
                    <span>{{ fmtMetric(row.effective_target[card.key], card.key) }}</span>
                    <span class="muted">/ {{ fmtMetric(row.actual[card.key], card.key) }}</span>
                    <el-tag size="small" :type="rateType(row.achievement[card.key])">{{ fmt(row.achievement[card.key]) }}%</el-tag>
                  </div>
                </template>
              </el-table-column>
              <el-table-column :label="$t('个人成交额')" width="120" align="right">
                <template #default="{ row }">{{ fmt(row.commission?.deal_amount) }}</template>
              </el-table-column>
              <el-table-column :label="$t('个人提成')" width="110" align="right">
                <template #default="{ row }">{{ fmt(row.commission?.personal_commission) }}</template>
              </el-table-column>
              <el-table-column :label="$t('团队提成')" width="110" align="right">
                <template #default="{ row }">{{ fmt(row.commission?.team_bonus) }}</template>
              </el-table-column>
              <el-table-column :label="$t('提成合计')" width="110" align="right">
                <template #default="{ row }">{{ fmt(row.commission?.total) }}</template>
              </el-table-column>
              <el-table-column :label="$t('操作')" width="110" fixed="right" class-name="target-inline-actions">
                <template #default="{ row }">
                  <el-button
                    size="small"
                    text
                    type="primary"
                    :disabled="!auth.isAdmin && Boolean(row.pending_change)"
                    @click="openStaff(row)"
                  >{{ $t('设置目标') }}</el-button>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </div>

        <ScrollTable v-if="!isClerk" ref="tableRef" :loader="fetchPage" height="calc(100vh - 390px)">
          <el-table-column prop="store_name" :label="$t('门店')" min-width="130" sortable="custom" />
          <el-table-column prop="year_month" :label="$t('年月')" width="100" sortable="custom" />
          <el-table-column :label="$t('季节')" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.season_type === 'off' ? 'info' : 'success'">
                {{ $t(row.season_type === 'off' ? '淡季' : '旺季') }} ×{{ row.season_coefficient }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('目标档位')" width="100">
            <template #default="{ row }">{{ tierLabel(row.target_tier) }}</template>
          </el-table-column>
          <el-table-column :label="$t('折算模式')" width="110">
            <template #default="{ row }">
              <el-tag size="small" :type="row.equivalent_mode === 'revenue' ? 'warning' : 'success'">
                {{ $t(row.equivalent_mode === 'revenue' ? '营收当量' : '装机当量') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('折算成交（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ fmt(row.effective_converted_deal_target) }}</span>
                <span class="muted">/ {{ fmt(row.actual_deal_weighted) }}</span>
                <el-tag size="small" :type="rateType(row.achievement_deal)">{{ fmt(row.achievement_deal) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('新增客户（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ fmt(row.effective_new_customer_target) }}</span>
                <span class="muted">/ {{ fmt(row.actual_new_customer_weighted) }}</span>
                <el-tag size="small" :type="rateType(row.achievement_new_customer)">{{ fmt(row.achievement_new_customer) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('有效线索（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ row.effective_valid_lead_target }}</span>
                <span class="muted">/ {{ row.actual_valid_lead_count }}</span>
                <el-tag size="small" :type="rateType(row.achievement_valid_lead)">{{ fmt(row.achievement_valid_lead) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('新增线索（目标/实际/达成）')" min-width="180">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ row.effective_new_lead_target }}</span>
                <span class="muted">/ {{ row.actual_new_lead_count }}</span>
                <el-tag size="small" :type="rateType(row.achievement_new_lead)">{{ fmt(row.achievement_new_lead) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('线索转商机（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ row.effective_lead_to_prospect_target }}</span>
                <span class="muted">/ {{ row.actual_lead_to_prospect_count }}</span>
                <el-tag size="small" :type="rateType(row.achievement_lead_to_prospect)">{{ fmt(row.achievement_lead_to_prospect) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('商机成交（目标/实际/达成）')" min-width="190">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ row.effective_prospect_deal_target }}</span>
                <span class="muted">/ {{ row.actual_prospect_deal_count }}</span>
                <el-tag size="small" :type="rateType(row.achievement_prospect_deal)">{{ fmt(row.achievement_prospect_deal) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('成交金额（目标/实际/达成）')" min-width="200">
            <template #default="{ row }">
              <div class="metric">
                <span>{{ fmt(row.effective_deal_amount_target) }}</span>
                <span class="muted">/ {{ fmt(row.actual_deal_amount) }}</span>
                <el-tag size="small" :type="rateType(row.achievement_deal_amount)">{{ fmt(row.achievement_deal_amount) }}%</el-tag>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('线索→商机率（基准/实际）')" width="250">
            <template #default="{ row }">
              {{ fmt(row.baseline_conversion_rate) }}% / <strong>{{ fmt(row.actual_conversion_rate) }}%</strong>
            </template>
          </el-table-column>
          <el-table-column prop="adjust_remark" :label="$t('调整说明')" min-width="150" show-overflow-tooltip />
          <el-table-column prop="updated_by_name" :label="$t('最后调整人')" width="110" />
          <el-table-column prop="updated_at" :label="$t('调整时间')" min-width="155" sortable="custom" />
          <el-table-column :label="$t('操作')" width="140" class-name="target-inline-actions" fixed="right">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('调整') }}</el-button>
              <el-button v-if="auth.isAdmin" size="small" text type="danger" @click="remove(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <el-tab-pane v-if="!isClerk" :label="$t('绩效改进')" name="performance" lazy>
        <PerformanceCasesPanel
          :stores="stores"
          :store-id="filters.store_id"
          :is-admin="auth.isAdmin"
          :month="filters.year_month"
          @update:store-id="onPanelStoreChange"
        />
      </el-tab-pane>

      <el-tab-pane v-if="auth.isAdmin" :label="$t('当量折算配置')" name="conversion">
        <div class="tab-hint muted">
          {{ $t('装机当量 = 装机容量(kW) × 业务类型系数；营收当量 = 行折后销售额 ÷ 3.6kW 全包基准售价；零散小件（支架/线缆/配电箱/其他）默认不计入，可在开单时勾选纳入；退单按原确认月追溯扣减；结果保留两位小数。') }}
        </div>
        <el-form label-position="top" class="equivalent-form">
          <div class="form-row three">
            <el-form-item :label="$t('3.6kW 全包基准售价（USD）')">
              <el-input-number v-model="equivalentForm.base_price_3_6kw" :min="0.01" :precision="2" style="width:100%" />
            </el-form-item>
            <el-form-item :label="$t('户用业务类型系数')">
              <el-input-number v-model="equivalentForm.residential_coefficient" :min="0.01" :precision="3" style="width:100%" />
            </el-form-item>
            <el-form-item :label="$t('工商业业务类型系数')">
              <el-input-number v-model="equivalentForm.commercial_coefficient" :min="0.01" :precision="3" style="width:100%" />
            </el-form-item>
          </div>
          <el-button type="primary" :loading="saving" @click="saveEquivalent">{{ $t('保存配置') }}</el-button>
          <span class="muted" style="margin-left:10px">
            {{ $t('最后调整') }} {{ settings.equivalent?.updated_by_name || '-' }} {{ settings.equivalent?.updated_at || '' }}
          </span>
        </el-form>
      </el-tab-pane>

      <el-tab-pane v-if="auth.isAdmin" :label="$t('业务状态字典')" name="status">
        <div class="filters">
          <el-button type="primary" size="small" @click="openStatusRule()">+ {{ $t('新增状态规则') }}</el-button>
        </div>
        <el-table :data="settings.status_rules" size="small" border max-height="calc(100vh - 430px)">
          <el-table-column :label="$t('业务域')" width="110">
            <template #default="{ row }">{{ domainLabel(row.domain) }}</template>
          </el-table-column>
          <el-table-column prop="status" :label="$t('业务状态')" width="130" />
          <el-table-column :label="$t('识别口径')" width="130">
            <template #default="{ row }">{{ categoryLabel(row.category) }}</template>
          </el-table-column>
          <el-table-column :label="$t('状态名称')" min-width="150" show-overflow-tooltip>
            <template #default="{ row }">{{ $t(row.name) }}</template>
          </el-table-column>
          <el-table-column :label="$t('启用')" width="80">
            <template #default="{ row }">{{ row.enabled ? $t('是') : $t('否') }}</template>
          </el-table-column>
          <el-table-column prop="remark" :label="$t('备注')" min-width="150" />
          <el-table-column :label="$t('操作')" width="140">
            <template #default="{ row }">
              <el-button size="small" text type="primary" @click="openStatusRule(row)">{{ $t('编辑') }}</el-button>
              <el-button size="small" text type="danger" @click="removeStatusRule(row)">{{ $t('删除') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <!-- 月度目标新增 / 调整 -->
    <el-dialog v-model="dialog" :title="$t(editingId ? '调整月度目标' : '新增月度目标')" width="640px">
      <el-form label-position="top">
        <div class="form-row">
          <el-form-item :label="$t('门店')" required>
            <el-select v-model="form.store_id" style="width:100%" :disabled="!auth.isAdmin || Boolean(editingId)">
              <el-option v-for="store in stores" :key="store.id" :value="store.id" :label="store.name" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('年月')" required>
            <el-date-picker
              v-model="form.year_month" type="month" value-format="YYYY-MM"
              style="width:100%" :disabled="Boolean(editingId)"
            />
          </el-form-item>
        </div>
        <div class="form-row three">
          <el-form-item :label="$t('季节类型')">
            <el-select v-model="form.season_type" style="width:100%">
              <el-option :label="$t('旺季（系数 1.0）')" value="peak" />
              <el-option :label="$t('淡季（系数 0.8）')" value="off" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('目标档位')">
            <el-select v-model="form.target_tier" style="width:100%">
              <el-option v-for="tier in TIERS" :key="tier.value" :value="tier.value" :label="$t(tier.label)" />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('折算模式')">
            <el-select v-model="form.equivalent_mode" style="width:100%">
              <el-option :label="$t('装机当量模式')" value="capacity" />
              <el-option :label="$t('营收当量模式')" value="revenue" />
            </el-select>
          </el-form-item>
        </div>
        <div class="form-row">
          <el-form-item :label="$t('折算成交目标')">
            <el-input-number v-model="form.converted_deal_target" :min="0" :precision="2" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('新增客户目标')">
            <el-input-number v-model="form.new_customer_target" :min="0" :precision="2" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('有效线索目标')">
            <el-input-number v-model="form.valid_lead_target" :min="0" :precision="0" style="width:100%" />
          </el-form-item>
        </div>
        <div class="form-row">
          <el-form-item :label="$t('新增线索量目标')">
            <el-input-number v-model="form.new_lead_target" :min="0" :precision="0" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('线索转商机目标')">
            <el-input-number v-model="form.lead_to_prospect_target" :min="0" :precision="0" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('商机成交数量目标')">
            <el-input-number v-model="form.prospect_deal_target" :min="0" :precision="0" style="width:100%" />
          </el-form-item>
          <el-form-item :label="$t('成交金额目标')">
            <el-input-number
              v-model="form.deal_amount_target"
              :min="0"
              :precision="2"
              style="width:100%"
              :disabled="editingAmountMode === 'rollup'"
            />
            <div v-if="editingAmountMode === 'rollup'" class="muted form-hint">
              {{ $t('当前为按个人指标汇总模式，门店成交金额由系统求和，不能手工覆盖。') }}
            </div>
          </el-form-item>
        </div>
        <el-form-item :label="$t('基准线索→商机率（%）')">
          <el-input-number v-model="form.baseline_conversion_rate" :min="0" :max="100" :precision="2" style="width:220px" />
          <div class="muted form-hint">
            {{ $t('作为「线索→商机率」的基准参照值（当月转商机数 ÷ 当月新增线索数），仅用于对比展示，不参与提成与 PIP 计算。') }}
          </div>
        </el-form-item>
        <el-form-item :label="$t('调整说明')">
          <el-input v-model="form.adjust_remark" maxlength="255" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 业务状态规则编辑 -->
    <el-dialog v-model="statusDialog" :title="$t(statusForm.id ? '编辑状态规则' : '新增状态规则')" width="480px">
      <el-form label-position="top">
        <el-form-item :label="$t('业务域')" required>
          <el-select v-model="statusForm.domain" style="width:100%">
            <el-option v-for="domain in DOMAINS" :key="domain.value" :value="domain.value" :label="$t(domain.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('业务状态')" required>
          <el-input v-model="statusForm.status" maxlength="40" />
        </el-form-item>
        <el-form-item :label="$t('识别口径')" required>
          <el-select v-model="statusForm.category" style="width:100%">
            <el-option v-for="category in CATEGORIES" :key="category.value" :value="category.value" :label="$t(category.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('状态名称')">
          <el-select
            v-model="statusForm.name"
            filterable
            allow-create
            default-first-option
            clearable
            maxlength="80"
            style="width:100%"
            :placeholder="$t('状态名称')"
          >
            <el-option
              v-for="name in STATUS_NAME_OPTIONS"
              :key="name"
              :label="$t(name)"
              :value="name"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('启用')">
          <el-switch v-model="statusForm.enabled" />
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="statusForm.remark" maxlength="255" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="statusDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="saveStatusRule">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 店员个人金额指标 / 新人 / 豁免 / 审批提交 -->
    <StaffTargetDialog
      v-model="staffDialog"
      :member="staffMember"
      :month="filters.year_month"
      :store-id="filters.store_id"
      :is-admin="auth.isAdmin"
      @saved="onStaffSaved"
    />
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del, getToken } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import ScrollTable from '@/components/ScrollTable.vue';
import MarqueeButton from '@/components/MarqueeButton.vue';
import StaffTargetDialog from './components/StaffTargetDialog.vue';
import PerformanceCasesPanel from './components/PerformanceCasesPanel.vue';
import {
  DEFAULT_SALES_AMOUNT_TARGET,
  targetSourceLabel,
  targetSourceTagType,
  assessmentModeLabel,
  assessmentModeTagType,
  rewardMeta,
  fmtUsd,
  toNumber,
} from './targetMeta';

const auth = useAuthStore();
const currentMonth = new Date().toISOString().slice(0, 7);
const isClerk = computed(() => auth.role === 'store_clerk');
const activeTab = ref('targets');
const stores = ref([]);
const tableRef = ref(null);
const summary = ref(null);
const staffDialog = ref(false);
const staffMember = ref({});
const switchingMode = ref(false);
const DEFAULT_AMOUNT = DEFAULT_SALES_AMOUNT_TARGET;
const filters = reactive({
  year_month: currentMonth,
  store_id: auth.isAdmin ? null : auth.user?.store_id || null,
});
const dialog = ref(false);
const editingId = ref(null);
const editingAmountMode = ref('rollup');
const saving = ref(false);
const form = ref({});

const settings = ref({ conversion_rules: [], status_rules: [], equivalent: {} });
const equivalentForm = ref({ base_price_3_6kw: 3600, residential_coefficient: 1, commercial_coefficient: 1.2 });
const statusDialog = ref(false);
const statusForm = ref({});

// ===== 销售金额主口径：个人 USD 指标 + 门店求和 / 店员只读门店卡 =====
const amountMode = computed(() =>
  summary.value?.amount_target_mode
  || summary.value?.target?.amount_target_mode
  || 'legacy_manual');
const rollupMembers = computed(() => summary.value?.members || []);
const rollupAmount = computed(() => {
  if (summary.value?.rollup_amount !== undefined && summary.value?.rollup_amount !== null) {
    return toNumber(summary.value.rollup_amount);
  }
  return rollupMembers.value.reduce(
    (sum, m) => (m.include_in_store_total === false ? sum : sum + toNumber(m.sales_amount_target)),
    0,
  );
});
const rollupFormula = computed(() => rollupMembers.value
  .filter((m) => m.include_in_store_total !== false)
  .map((m) => fmtUsd(m.sales_amount_target))
  .join(' + '));
const storeAmountTarget = computed(() => (amountMode.value === 'rollup'
  ? rollupAmount.value
  : toNumber(summary.value?.target?.deal_amount ?? summary.value?.effective_target?.deal_amount)));
const storeAmountActual = computed(() =>
  toNumber(summary.value?.actual?.deal_amount ?? summary.value?.commission?.store_deal_amount));
const storeAmountRate = computed(() => (storeAmountTarget.value > 0
  ? (storeAmountActual.value / storeAmountTarget.value) * 100
  : 0));
const storeReward = computed(() => rewardMeta(summary.value?.performance_reward));

// 店员视图：只读门店汇总（后端增量 store_summary）+ 本人指标
const clerkStore = computed(() => summary.value?.store_summary || null);
const clerkStoreTarget = computed(() => toNumber(
  clerkStore.value?.sales_amount_target
  ?? clerkStore.value?.amount_target
  ?? clerkStore.value?.effective_target?.deal_amount,
));
const clerkStoreActual = computed(() => toNumber(
  clerkStore.value?.actual_deal_amount
  ?? clerkStore.value?.actual?.deal_amount
  ?? clerkStore.value?.deal_amount,
));
const clerkStoreRate = computed(() => {
  const direct = clerkStore.value?.achievement?.sales_amount
    ?? clerkStore.value?.achievement?.deal_amount
    ?? clerkStore.value?.achievement_rate;
  if (direct !== undefined && direct !== null) return toNumber(direct);
  return clerkStoreTarget.value > 0 ? (clerkStoreActual.value / clerkStoreTarget.value) * 100 : 0;
});
const clerkStoreReward = computed(() => rewardMeta(clerkStore.value?.performance_reward));
const myAmountTarget = computed(() => toNumber(
  summary.value?.sales_amount_target ?? summary.value?.self?.sales_amount_target,
  DEFAULT_SALES_AMOUNT_TARGET,
));
const myAmountActual = computed(() =>
  toNumber(summary.value?.actual?.deal_amount ?? summary.value?.commission?.deal_amount));
const myAmountRate = computed(() => {
  const direct = summary.value?.achievement?.sales_amount ?? summary.value?.achievement?.deal_amount;
  if (direct !== undefined && direct !== null) return toNumber(direct);
  return myAmountTarget.value > 0 ? (myAmountActual.value / myAmountTarget.value) * 100 : 0;
});
const mySource = computed(() =>
  summary.value?.target_source || summary.value?.sales_amount_target_source || 'default');
const myReward = computed(() => rewardMeta(summary.value?.performance_reward));
function memberReward(row) { return rewardMeta(row?.performance_reward); }
function sourceText(source, carriedFromMonth) { return targetSourceLabel(source, carriedFromMonth); }
const sourceTagType = targetSourceTagType;

function onPanelStoreChange(storeId) {
  filters.store_id = storeId;
  loadSummary();
}

const TIERS = [
  { value: 'conservative', label: '保底' },
  { value: 'standard', label: '标准' },
  { value: 'challenge', label: '冲刺' },
];
const DOMAINS = [
  { value: 'lead', label: '线索' },
  { value: 'customer', label: '客户' },
  { value: 'order', label: '订单' },
];
const CATEGORIES = [
  { value: 'valid_lead', label: '有效线索' },
  { value: 'new_customer', label: '新增客户' },
  { value: 'deal', label: '成交' },
  { value: 'exclude', label: '不计入' },
];
const STATUS_NAME_OPTIONS = [
  '新建', '跟进中', '已转客户', '已流失', '未分配', '已分配', '已联系', '已合格',
  '不合格', '流失线索', '新增客户', '草稿', '已确认', '已作废',
];
const SUMMARY_METRICS = [
  { key: 'converted_deal', label: '折算成交' },
  { key: 'new_customer', label: '新增客户（折算）' },
  { key: 'valid_lead', label: '有效线索' },
];
const FUNNEL_METRICS = [
  { key: 'new_lead', label: '新增线索量' },
  { key: 'lead_to_prospect', label: '线索转商机' },
  { key: 'prospect_deal', label: '商机成交数量' },
  { key: 'deal_amount', label: '成交金额' },
];
const STORE_SUMMARY_METRICS = [...SUMMARY_METRICS, ...FUNNEL_METRICS];

const fmt = (value) => (value === null || value === undefined ? '-' : Number(value).toFixed(2));
const fmtRate = (value) => Number(Number(value ?? 0).toFixed(2));
// 个人提成拆分：提供人 = 总额 × 提供人占比，跟进人拿剩余；同一人时全额领取
function splitShare(commission, which) {
  const total = Number(commission?.personal_rate) || 0;
  const pct = Math.min(100, Math.max(0, Number(commission?.provider_share_pct) || 0));
  const provider = Math.round(total * pct) / 100;
  return fmtRate(which === 'provider' ? provider : total - provider);
}
const providerShareOf = (commission) => splitShare(commission, 'provider');
const ownerShareOf = (commission) => splitShare(commission, 'owner');
const INT_METRICS = new Set(['valid_lead', 'new_lead', 'lead_to_prospect', 'prospect_deal']);
const fmtMetric = (value, key) => {
  if (value === null || value === undefined) return '-';
  return INT_METRICS.has(key) ? String(Math.round(Number(value))) : Number(value).toFixed(2);
};
const rateType = (value) => (Number(value) >= 100 ? 'success' : Number(value) >= 60 ? 'warning' : 'danger');
const tierLabel = (value) => t((TIERS.find((item) => item.value === value) || {}).label || value || '-');
const domainLabel = (value) => t((DOMAINS.find((item) => item.value === value) || {}).label || value || '-');
const categoryLabel = (value) => t((CATEGORIES.find((item) => item.value === value) || {}).label || value || '-');

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (filters.year_month) params.set('year_month', filters.year_month);
  if (filters.store_id) params.set('store_id', filters.store_id);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/monthly-targets?${params.toString()}`);
}
function load() {
  if (!isClerk.value) tableRef.value?.reload();
  loadSummary();
}

async function loadSummary() {
  if (auth.isAdmin && !filters.store_id) { summary.value = null; return; }
  const params = new URLSearchParams();
  if (filters.year_month) params.set('year_month', filters.year_month);
  if (filters.store_id) params.set('store_id', filters.store_id);
  summary.value = await get(`/project/monthly-targets/summary?${params.toString()}`);
}

function openStaff(member) {
  // 直接传递 summary.members 原始行，弹窗负责金额/考核/豁免字段初始化与提交
  staffMember.value = { ...member };
  staffDialog.value = true;
}

async function onStaffSaved() {
  staffDialog.value = false;
  await loadSummary();
}

// legacy_manual 月份切换为按个人汇总：复用现有 PATCH /monthly-targets/:id
async function switchToRollup() {
  const targetId = summary.value?.target?.id || summary.value?.store_target_id || null;
  if (!targetId) {
    ElMessage.info(t('当前月份尚无门店目标记录，请先新增/保存门店目标，或等待汇总接口返回目标记录后再切换。'));
    return;
  }
  try {
    await ElMessageBox.confirm(
      t('切换为按个人汇总后，门店销售金额目标将等于纳入汇总成员的个人指标之和，确认切换？'),
      t('切换汇总模式'),
      { confirmButtonText: t('确认切换'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  switchingMode.value = true;
  try {
    await patch(`/project/monthly-targets/${targetId}`, { amount_target_mode: 'rollup' });
    ElMessage.success(t('已切换为按个人汇总'));
    await loadSummary();
  } catch (error) {
    ElMessage.error(error.message || t('切换失败'));
  } finally {
    switchingMode.value = false;
  }
}

function openCreate() {
  editingId.value = null;
  form.value = {
    store_id: auth.isAdmin ? filters.store_id : auth.user?.store_id,
    year_month: filters.year_month || currentMonth,
    season_type: 'peak',
    target_tier: 'standard',
    equivalent_mode: 'capacity',
    converted_deal_target: 0,
    new_customer_target: 0,
    valid_lead_target: 0,
    new_lead_target: 0,
    lead_to_prospect_target: 0,
    prospect_deal_target: 0,
    deal_amount_target: 0,
    baseline_conversion_rate: 0,
    adjust_remark: '',
  };
  editingAmountMode.value = 'rollup';
  dialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  editingAmountMode.value = row.amount_target_mode || 'legacy_manual';
  form.value = {
    store_id: row.store_id,
    year_month: row.year_month,
    season_type: row.season_type,
    target_tier: row.target_tier,
    equivalent_mode: row.equivalent_mode || 'capacity',
    converted_deal_target: Number(row.converted_deal_target),
    new_customer_target: Number(row.new_customer_target),
    valid_lead_target: Number(row.valid_lead_target),
    new_lead_target: Number(row.new_lead_target),
    lead_to_prospect_target: Number(row.lead_to_prospect_target),
    prospect_deal_target: Number(row.prospect_deal_target),
    deal_amount_target: Number(row.deal_amount_target),
    baseline_conversion_rate: Number(row.baseline_conversion_rate),
    adjust_remark: row.adjust_remark || '',
  };
  dialog.value = true;
}

async function save() {
  if (!form.value.store_id) return ElMessage.warning(t('请选择门店'));
  if (!form.value.year_month) return ElMessage.warning(t('请选择年月'));
  saving.value = true;
  try {
    if (editingId.value) await patch(`/project/monthly-targets/${editingId.value}`, form.value);
    else await post('/project/monthly-targets', form.value);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

async function remove(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除「{store}」{month} 的月度目标？', { store: row.store_name, month: row.year_month }),
      t('删除月度目标'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/monthly-targets/${row.id}`);
    ElMessage.success(t('已删除'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}

async function exportCsv() {
  const params = new URLSearchParams();
  if (filters.year_month) params.set('year_month', filters.year_month);
  if (filters.store_id) params.set('store_id', filters.store_id);
  const response = await fetch(`/pv/api/erp/project/monthly-targets/export?${params.toString()}`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });
  if (!response.ok) return ElMessage.error(t('导出失败'));
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `store-monthly-targets-${filters.year_month || currentMonth}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

async function loadSettings(force = false) {
  if (!force && settings.value.conversion_rules.length) return;
  settings.value = await get('/project/target-settings');
  const equivalent = settings.value.equivalent || {};
  equivalentForm.value = {
    base_price_3_6kw: Number(equivalent.base_price_3_6kw ?? 3600),
    residential_coefficient: Number(equivalent.residential_coefficient ?? 1),
    commercial_coefficient: Number(equivalent.commercial_coefficient ?? 1.2),
  };
}

function onTabChange(name) {
  if (name !== 'targets' && auth.isAdmin) loadSettings();
}

async function saveEquivalent() {
  saving.value = true;
  try {
    await patch('/project/target-settings/equivalent', equivalentForm.value);
    ElMessage.success(t('已保存'));
    await loadSettings(true);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

function openStatusRule(row = null) {
  statusForm.value = row ? {
    id: row.id, domain: row.domain, status: row.status, category: row.category,
    name: row.name || '', enabled: Boolean(row.enabled), remark: row.remark || '',
  } : {
    id: null, domain: 'lead', status: '', category: 'valid_lead', name: '', enabled: true, remark: '',
  };
  statusDialog.value = true;
}

async function saveStatusRule() {
  if (!statusForm.value.status) return ElMessage.warning(t('请填写业务状态'));
  saving.value = true;
  try {
    const payload = { ...statusForm.value, enabled: statusForm.value.enabled ? 1 : 0 };
    if (statusForm.value.id) await patch(`/project/target-settings/status-rules/${statusForm.value.id}`, payload);
    else await post('/project/target-settings/status-rules', payload);
    ElMessage.success(t('已保存'));
    statusDialog.value = false;
    await loadSettings(true);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

async function removeStatusRule(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除状态规则「{status}」？', { status: row.status }),
      t('删除状态规则'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/target-settings/status-rules/${row.id}`);
    ElMessage.success(t('已删除'));
    await loadSettings(true);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}

onMounted(async () => {
  const master = await get('/master/options');
  stores.value = master.stores || [];
  if (!filters.store_id && stores.value.length) filters.store_id = stores.value[0].id;
  if (auth.isAdmin) await loadSettings();
  await loadSummary();
});
</script>

<style scoped>
.metric { display: flex; align-items: center; gap: 8px; }
.form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 12px; }
.form-row.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.equivalent-form { max-width: 900px; }
.tab-hint { margin-bottom: 12px; font-size: 12px; }
.summary-panel { margin-bottom: 14px; }
.summary-title { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; font-weight: 600; }
.summary-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 10px 0; }
.summary-card {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
  min-width: 0;
}
.summary-label { font-weight: 600; margin-bottom: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.summary-line { font-size: 13px; line-height: 22px; }
.block-title { font-weight: 600; margin: 10px 0 8px; }

/* 销售金额主口径卡片 */
.amount-hero {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin: 10px 0 14px;
}
.amount-card {
  border: 1px solid var(--el-border-color-light);
  border-left: 4px solid var(--el-color-primary);
  border-radius: 10px;
  padding: 12px 14px;
  background: var(--el-bg-color);
  min-width: 0;
  box-shadow: var(--el-box-shadow-lighter);
}
.amount-card--primary { border-left-color: var(--el-color-success); }
.amount-card--store { grid-column: 1 / -1; border-left-color: var(--el-color-warning); }
.amount-card__head {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;
}
.amount-card__title { font-weight: 700; font-size: 14px; }
.amount-card__value {
  font-size: 28px; font-weight: 700; line-height: 1.25; color: var(--el-color-primary);
  word-break: break-all;
}
.amount-card--primary .amount-card__value { color: var(--el-color-success); }
.amount-card__line {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  font-size: 13px; line-height: 24px;
}
.amount-gap { margin-left: 8px; }
.amount-reason { flex-basis: 100%; font-size: 12px; line-height: 1.6; }
.amount-empty { padding: 12px 0; }
.rollup-box { margin-top: 8px; border-top: 1px dashed var(--el-border-color); padding-top: 8px; }
.rollup-formula { font-size: 13px; line-height: 1.7; word-break: break-word; }
.rollup-sum { font-weight: 700; color: var(--el-color-success); }
.rollup-members { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.rollup-chip { max-width: 100%; }
.legacy-box { margin-top: 8px; }
.legacy-actions { display: flex; align-items: center; gap: 10px; margin-top: 8px; flex-wrap: wrap; }
.legacy-hint { font-size: 12px; line-height: 1.6; }
.amount-cell { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.amount-cell__sub { display: flex; align-items: center; gap: 6px; margin-top: 4px; flex-wrap: wrap; }
.form-hint { font-size: 12px; line-height: 1.5; margin-top: 4px; }
:deep(td.target-inline-actions .cell) { white-space: nowrap; }

@media (max-width: 768px) {
  .summary-grid { grid-template-columns: 1fr; }
  .form-row, .form-row.three, .form-row:nth-child(3) { grid-template-columns: 1fr; }
  .amount-hero { grid-template-columns: 1fr; gap: 8px; }
  .amount-card--store { grid-column: auto; }
  .amount-card__value { font-size: 24px; }
  .amount-card { padding: 10px 12px; }
  .legacy-actions .el-button { width: 100%; margin-left: 0; }
}
</style>
