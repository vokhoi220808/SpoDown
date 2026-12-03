import express from 'express';

export function createHealthRouter(runtimeState) {
  const router = express.Router();

  router.get('/live', (req, res) => {
    res.json({
      data: {
        status: 'alive',
        uptimeSec: Math.round(process.uptime()),
        pid: process.pid,
      },
      requestId: req.requestId,
    });
  });

  router.get('/ready', (req, res) => {
    if (runtimeState.isShuttingDown) {
      return res.status(503).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Server đang trong quá trình tắt an toàn.',
          requestId: req.requestId,
        },
      });
    }

    res.json({
      data: {
        status: 'ready',
        activeJobs: runtimeState.getActiveJobsCount(),
        publicMode: runtimeState.publicMode,
      },
      requestId: req.requestId,
    });
  });

  return router;
}
