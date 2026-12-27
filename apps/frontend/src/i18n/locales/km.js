import core from './km/core';
import login from './km/login';
import layout from './km/layout';
import dashboard from './km/dashboard';
import sales from './km/sales';
import systemCompletion from './km/systemCompletion';
import systemCompletionExtra from './km/systemCompletionExtra';
import promotions from './km/promotions';
import orderSimulator from './km/orderSimulator';
import projects from './km/projects';
import projectDetail from './km/projectDetail';
import inventory from './km/inventory';
import finance from './km/finance';
import master from './km/master';
import pdm from './km/pdm';
import users from './km/users';
import agent from './km/agent';
import notification from './km/notification';
import aftersales from './km/aftersales';
import fileUploader from './km/fileUploader';
import procurement from './km/procurement';

export default Object.assign(
  {},
  login, layout, dashboard, sales, systemCompletion, systemCompletionExtra, promotions, orderSimulator, projects, projectDetail, inventory, finance,
  master, pdm, users, agent, notification, aftersales, fileUploader, procurement,
  core,
);
