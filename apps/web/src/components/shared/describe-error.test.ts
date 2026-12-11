import { describe, expect, it } from 'vitest';
import { ApiError } from '~/services/api/client';
import { describeError, SERVER_ERROR_TEXT } from './describe-error';

describe('describeError', () => {
  it('words a server failure calmly and keeps the status for the small print', () => {
    expect(describeError(new ApiError(503, 'INTERNAL', 'Service Unavailable'))).toEqual({
      message: SERVER_ERROR_TEXT,
      code: 'Error 503',
    });
    expect(describeError(new ApiError(500, 'INTERNAL', 'Internal Server Error'), 'Fallback')).toEqual({
      message: SERVER_ERROR_TEXT,
      code: 'Error 500',
    });
  });

  it("shows the server's own words for a refused request", () => {
    expect(describeError(new ApiError(404, 'NOT_FOUND', 'Repo not found'))).toEqual({
      message: 'Repo not found',
      code: null,
    });
    expect(describeError(new ApiError(422, 'UNPROCESSABLE', ''), 'Check the form')).toEqual({
      message: 'Check the form',
      code: null,
    });
  });

  it('falls back for network errors without a message and for unknown values', () => {
    expect(describeError(new TypeError('Failed to fetch'))).toEqual({
      message: 'Failed to fetch',
      code: null,
    });
    expect(describeError(null, 'Nothing came back')).toEqual({ message: 'Nothing came back', code: null });
    expect(describeError('boom')).toEqual({ message: undefined, code: null });
  });
});
