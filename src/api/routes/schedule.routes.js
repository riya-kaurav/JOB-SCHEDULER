import {
  createSchedule,
  listSchedules,
  updateSchedule
} from '../controllers/schedule.controller.js';

import { z } from 'zod';
import authMiddleware from '../../middlewares/auth.middleware.js';

async function schedulesRoutes(fastify, _options) {
  
  // Create schedule
  fastify.post(
    '/api/v1/schedules',
    { onRequest: authMiddleware },
    createSchedule
  );

  // List schedules
  fastify.get(
    '/api/v1/schedules',
    { onRequest: authMiddleware },
    listSchedules
  );

  // Update schedule
  fastify.patch(
    '/api/v1/schedules/:id',
    { onRequest: authMiddleware, schema: { params: z.object({ id: z.uuid() }) } },
    updateSchedule
  );
}

export default schedulesRoutes;