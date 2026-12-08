const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';

export interface SystemHealthResponse {
  success: boolean;
  data: {
    service: string;
    status: 'ok' | 'degraded';
    environment: string;
    timestamp: string;
    dependencies: {
      database: { status: 'up' | 'down'; latencyMs?: number };
      redis: { status: 'up' | 'down'; latencyMs?: number };
    };
    paymentProvider: {
      name: string;
      configured: boolean;
    };
  };
}

export async function fetchSystemHealth(): Promise<SystemHealthResponse> {
  const response = await fetch(`${API_URL}/health`);
  const json = (await response.json()) as SystemHealthResponse;
  if (!json || !json.data) {
    throw new Error('Invalid health payload');
  }
  return json;
}
