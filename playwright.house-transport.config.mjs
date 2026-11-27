import config from './playwright.config.mjs';
// This scenario installs a 15MB synthetic historical House and explicit access
// rows. Keep that destructive fault fixture outside the shared workflow run.
export default {...config,testIgnore:[],testMatch:'zz-house-transport.spec.mjs'};
