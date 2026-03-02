// Windows service installer using node-windows
const path = require('path');
const { Service } = require('node-windows');

const svc = new Service({
  name: 'DigitalTwinWarehouse',
  description: 'Digital Twin Warehouse backend server (Node.js)',
  script: path.join(__dirname, 'index.js'),
  wait: 1,
  grow: 0.25,
  maxRetries: 3,
  env: [{ name: 'NODE_ENV', value: 'production' }]
});

svc.on('install', () => {
  console.log('Service installed');
  svc.start();
});

svc.on('alreadyinstalled', () => console.log('Service already installed'));
svc.on('start', () => console.log('Service started'));
svc.on('stop', () => console.log('Service stopped'));
svc.on('uninstall', () => console.log('Service uninstalled'));
svc.on('error', (e) => console.error('Service error:', e));

const action = process.argv[2] || 'install';
switch (action) {
  case 'install': svc.install(); break;
  case 'uninstall': svc.uninstall(); break;
  case 'start': svc.start(); break;
  case 'stop': svc.stop(); break;
  default:
    console.log('Usage: node service.cjs [install|uninstall|start|stop]');
}
