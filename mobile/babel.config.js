module.exports = function (api) {
  api.cache(true);
  return {
    presets: [
      ['babel-preset-expo', { jsxImportSource: 'nativewind' }],
      'nativewind/babel',
    ],
    plugins: [
      // Must stay last — Reanimated's plugin rewrites worklets and expects to run after
      // every other transform.
      'react-native-reanimated/plugin',
    ],
  };
};
