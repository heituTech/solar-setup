import core from './km/core';
import login from './km/login';
import layout from './km/layout';
import dashboard from './km/dashboard';
import sales from './km/sales';
import projects from './km/projects';
import projectDetail from './km/projectDetail';
import inventory from './km/inventory';
import finance from './km/finance';
import master from './km/master';
import users from './km/users';
import agent from './km/agent';
import notification from './km/notification';
import aftersales from './km/aftersales';
import fileUploader from './km/fileUploader';

export default Object.assign(
  {},
  login, layout, dashboard, sales, projects, projectDetail, inventory, finance,
  master, users, agent, notification, aftersales, fileUploader,
  core,
);
