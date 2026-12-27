import core from './en/core';
import login from './en/login';
import layout from './en/layout';
import dashboard from './en/dashboard';
import sales from './en/sales';
import targets from './en/targets';
import systemCompletion from './en/systemCompletion';
import promotions from './en/promotions';
import orderSimulator from './en/orderSimulator';
import projects from './en/projects';
import projectDetail from './en/projectDetail';
import inventory from './en/inventory';
import finance from './en/finance';
import master from './en/master';
import pdm from './en/pdm';
import users from './en/users';
import agent from './en/agent';
import notification from './en/notification';
import aftersales from './en/aftersales';
import fileUploader from './en/fileUploader';
import procurement from './en/procurement';

// 页面词典在前，core 在后：保证状态/角色/公共字段等全局词条以统一译法为准
export default Object.assign(
  {},
  login, layout, dashboard, sales, targets, systemCompletion, promotions, orderSimulator, projects, projectDetail, inventory, finance,
  master, pdm, users, agent, notification, aftersales, fileUploader, procurement,
  core,
);
