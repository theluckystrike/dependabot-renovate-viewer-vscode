'use strict';
module.exports = {
  prefix: 'zovoDepbotview',
  triesKey: 'zovoDepbotview.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditDepbotConfig', title: 'Audit Dependabot & Renovate risks', command: 'zovoDepbotview.auditDepbotConfig' },
    { id: 'diffDepbotConfigs', title: 'Compare two Dependabot or Renovate configs', command: 'zovoDepbotview.diffDepbotConfigs' },
    { id: 'exportDepbotInventory', title: 'Export dependency automation inventory', command: 'zovoDepbotview.exportDepbotInventory' },
  ],
};
