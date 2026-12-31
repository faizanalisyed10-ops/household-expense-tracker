const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// Keep the local Android SDK and Gradle caches out of Metro's file watcher.
const existing = config.resolver.blockList ?? [];
config.resolver.blockList = [
  ...[existing].flat(),
  /[/\\]\.tools[/\\].*/,
  /[/\\]modules[/\\]receipt-scanner[/\\]android[/\\]build[/\\].*/,
];
module.exports = config;
