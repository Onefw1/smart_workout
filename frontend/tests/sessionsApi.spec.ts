import { describe, expect, it } from 'vitest'
import { apiRequest } from '@/services/httpClient'
import {
  createTrainingSession,
  getSessionRecordingUrl,
  getSessionReviewDetail,
  listTrainingSessions,
  uploadSessionRecording,
} from '@/services/sessionsApi'
import type { SessionCreateRequest, SessionReviewDetail } from '@/services/types'
import { estimateDataUrlDecodedBytes } from '@/vision/snapshotCapture'

describe('Sessions API & snapshot byte estimator', () => {
  it('estimates exact Base64 Data URL decoded byte length', () => {
    const sample = Buffer.from('smart-fitness-coach-jpeg-bytes').toString('base64')
    const dataUrl = `data:image/jpeg;base64,${sample}`
    expect(estimateDataUrlDecodedBytes(dataUrl)).toBe(
      Buffer.byteLength('smart-fitness-coach-jpeg-bytes'),
    )
    expect(estimateDataUrlDecodedBytes('invalid')).toBe(0)
  })

  it('exposes typed sessionsApi functions aligned with /api/v1/sessions', async () => {
    expect(typeof createTrainingSession).toBe('function')
    expect(typeof listTrainingSessions).toBe('function')
    expect(typeof getSessionReviewDetail).toBe('function')
    expect(typeof uploadSessionRecording).toBe('function')
    expect(typeof getSessionRecordingUrl).toBe('function')

    const payload: SessionCreateRequest = {
      persona_key: 'normal_trainee',
      workout_plan_id: null,
      exercise_code: 'squat',
      input_source: 'sandbox_video',
      started_at: '2026-12-26T10:00:00Z',
      ended_at: '2026-12-26T10:00:25Z',
      total_duration_ms: 25000,
      rpe_score: 9,
      reps: [
        {
          rep_index: 1,
          quality_score: 92,
          duration_ms: 2100,
          eccentric_ms: 1000,
          min_primary_angle_deg: 89,
          max_trunk_lean_deg: 24,
          min_body_line_angle_deg: null,
          min_knee_ankle_ratio: 0.95,
          error_codes: [],
          angle_deviations: [],
          snapshot_data_url: null,
        },
      ],
    }

    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe('http://localhost:8000/api/v1/sessions')
      expect(init?.method).toBe('POST')
      const body = JSON.parse(String(init?.body)) as SessionCreateRequest
      expect(body.exercise_code).toBe('squat')
      expect(body.rpe_score).toBe(9)
      expect(body.reps).toHaveLength(1)

      const responseBody: SessionReviewDetail = {
        session_id: 99,
        persona_key: 'normal_trainee',
        workout_plan_id: null,
        exercise_code: 'squat',
        exercise_name: '自重深蹲',
        input_source: 'sandbox_video',
        started_at: payload.started_at,
        ended_at: payload.ended_at,
        total_duration_ms: 25000,
        valid_reps: 1,
        overall_score: 92,
        baseline_score: 92,
        baseline_duration_ms: 2100,
        inflection_rep_index: null,
        inflection_reason: null,
        inflection_message: '全程动作稳定，未出现明显力竭拐点',
        session_load_score: 2.95,
        rpe_score: 9,
        rpe_calibration_factor: 1.18,
        error_summary: {},
        weakness_summary: '稳定',
        next_set_advice: '保持',
        reps: [],
        has_recording: false,
        recording_mime_type: null,
        recording_size_bytes: null,
        recording_duration_ms: null,
      }

      return new Response(JSON.stringify(responseBody), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const res = await apiRequest<SessionReviewDetail>('/api/v1/sessions', {
      method: 'POST',
      body: payload,
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    expect(res.session_id).toBe(99)
    expect(res.inflection_rep_index).toBeNull()
    expect(res.rpe_score).toBe(9)
    expect(res.rpe_calibration_factor).toBe(1.18)
    expect(res.has_recording).toBe(false)
  })

  it('uploads raw recording binary and derives playback URL with persona query', async () => {
    const blob = new Blob(['smart-workout-video'], { type: 'video/webm;codecs=vp9' })
    const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe(
        'http://localhost:8000/api/v1/sessions/42/recording?persona_key=normal_trainee&duration_ms=4200',
      )
      expect(init?.method).toBe('POST')
      const headers = init?.headers as Record<string, string>
      expect(headers['Content-Type']).toBe('video/webm')
      expect(init?.body).toBe(blob)

      const responseBody: SessionReviewDetail = {
        session_id: 42,
        persona_key: 'normal_trainee',
        workout_plan_id: null,
        exercise_code: 'squat',
        exercise_name: '自重深蹲',
        input_source: 'camera',
        started_at: '2026-12-27T10:00:00Z',
        ended_at: '2026-12-27T10:00:20Z',
        total_duration_ms: 20000,
        valid_reps: 5,
        overall_score: 88,
        baseline_score: 90,
        baseline_duration_ms: 2000,
        inflection_rep_index: null,
        inflection_reason: null,
        inflection_message: '全程动作稳定，未出现明显力竭拐点',
        session_load_score: 4.2,
        rpe_score: 6,
        rpe_calibration_factor: 1.0,
        error_summary: {},
        weakness_summary: '稳定',
        next_set_advice: '保持',
        reps: [],
        has_recording: true,
        recording_mime_type: 'video/webm',
        recording_size_bytes: blob.size,
        recording_duration_ms: 4200,
      }
      return new Response(JSON.stringify(responseBody), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }) as typeof fetch

    const uploaded = await uploadSessionRecording(42, blob, {
      personaKey: 'normal_trainee',
      durationMs: 4200.4,
      baseUrl: 'http://localhost:8000',
      fetchImpl: mockFetch,
    })
    expect(uploaded.has_recording).toBe(true)
    expect(uploaded.recording_mime_type).toBe('video/webm')
    expect(uploaded.recording_size_bytes).toBe(blob.size)
    expect(uploaded.recording_duration_ms).toBe(4200)

    expect(
      getSessionRecordingUrl(42, 'normal_trainee', 'http://localhost:8000'),
    ).toBe('http://localhost:8000/api/v1/sessions/42/recording?persona_key=normal_trainee')
  })
})
