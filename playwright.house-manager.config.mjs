import config from './playwright.config.mjs';
// The manager scenario creates its own accounts and day records in a fresh test database.
export default {...config, testIgnore: [], testMatch: 'house-manager-day.spec.mjs'};
