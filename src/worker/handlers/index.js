import { emailHandler } from './email.handler.js';
import { reportHandler } from './report.handler.js';

export const handlers = { email: emailHandler, report: reportHandler };
export const JOB_TYPES = Object.keys(handlers);
