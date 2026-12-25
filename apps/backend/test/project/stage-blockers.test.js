'use strict';

/**
 * 阶段 blockers 纯判定测试（2026-12 P2：勘测到场 arrived 应视为预约完成）。
 * 运行：node --test apps/backend/test/project/stage-blockers.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const stages = require(path.join(__dirname, '..', '..', 'src', 'project', 'stages'));

function surveyBlockers(appointmentStatus) {
  return stages.stageBlockers({
    project: { status: 'surveying' },
    survey_appointment: appointmentStatus ? { status: appointmentStatus } : null,
    survey: { id: 1 }, // 已提交勘测，隔离预约判定
  }).survey;
}

test('勘测预约：confirmed 与 arrived 均不再阻塞', () => {
  assert.equal(surveyBlockers('confirmed').includes('survey_appointment_not_confirmed'), false);
  assert.equal(surveyBlockers('arrived').includes('survey_appointment_not_confirmed'), false);
});

test('勘测预约：pending_customer/缺预约 仍阻塞', () => {
  assert.equal(surveyBlockers('pending_customer').includes('survey_appointment_not_confirmed'), true);
  assert.equal(surveyBlockers(null).includes('survey_appointment_not_confirmed'), true);
});
