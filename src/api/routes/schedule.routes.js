import {
  createSchedule,
  listSchedules,
  updateSchedule,
  createScheduleSchema,
  updateScheduleSchema
} from '../controllers/schedule.controller.js';

import { z } from 'zod';
import authMiddleware from '../../middlewares/auth.middleware.js';

const date = z.codec(z.iso.datetime(), z.date(), {
  decode: (v) => new Date(v), encode: (d) => d.toISOString() });
const schedule = z.object({
  id: z.string(), tenant_id: z.string(), job_type: z.string(), payload: z.any(),
  cron_expr: z.string().nullable(), is_active: z.boolean().nullable(),
  last_run: date.nullable(), next_run: date.nullable(), created_at: date });
const one = z.object({ success: z.literal(true), data: schedule });
const fail = z.object({ success: z.literal(false), message: z.string() });
const invalid = z.union([fail,
  z.object({ success: z.literal(false), errors: z.array(z.any()) })]);
const loose = z.looseObject({ error: z.string().optional() });
const params = z.object({ id: z.uuid() });

const route = (summary, extra, response) => ({
  onRequest: authMiddleware,
  schema: { tags: ['Schedules'], summary, ...extra,
    security: [{ bearerAuth: [] }, { apiKey: [] }],
    response: { ...response, 401: loose, 500: z.looseObject({}) } } });

async function schedulesRoutes(fastify, _options) {
  fastify.post('/api/v1/schedules',
    route('Create a cron schedule', { body: createScheduleSchema }, { 201: one, 400: invalid }),
    createSchedule);
  fastify.get('/api/v1/schedules',
    route('List schedules', {}, { 200: z.object({ success: z.literal(true), data: z.array(schedule) }) }),
    listSchedules);
  fastify.patch('/api/v1/schedules/:id',
    route('Update a schedule', { params, body: updateScheduleSchema }, { 200: one, 400: invalid, 404: fail }),
    updateSchedule);
}

export default schedulesRoutes;
