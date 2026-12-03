const js = require('@eslint/js');
const globals = require('globals');

// app.js, servers.js e chat.js são scripts clássicos que partilham o escopo global (sem bundler)
const shared = Object.fromEntries(
  [
    // app.js
    '$', 'state', 'esc', 'api', 'showTab', 'localGet', 'localSet', 'refreshBots', 'renderInfo',
    // servers.js
    'SRV', 'FORM', 'clone', 'el', 'field', 'sw', 'num', 'txt', 'selectField', 'wordsArea', 'group', 'note',
    'insertAtCursor', 'val', 'put', 'confirmLeave', 'loadServers',
    // chat.js
    'KN', 'knConfirmLeave', 'loadChat', 'knModlog'
  ].map((n) => [n, 'writable'])
);

module.exports = [
  js.configs.recommended,
  {
    files: ['src/**/*.js', 'scripts/**/*.js', 'test/**/*.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: {
      'no-unused-vars': ['warn', { args: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  },
  {
    files: ['public/**/*.js'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'script', globals: { ...globals.browser, ...shared } },
    rules: {
      // funções globais usadas por outros scripts / HTML parecem "sem uso" pro ESLint
      'no-unused-vars': 'off',
      'no-redeclare': 'off',
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  }
];
