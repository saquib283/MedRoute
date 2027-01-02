import { resolveDoctorTravelDecision } from '@/lib/validation/lifecycle-schemas';

describe('resolveDoctorTravelDecision', () => {
  it('advances UNDER_REVIEW + UNDECIDED case to PRE_OP_CLEARANCE and DIAGNOSTIC_EVALUATION by default when India travel is recommended', () => {
    expect(
      resolveDoctorTravelDecision({
        currentStatus: 'UNDER_REVIEW',
        currentCarePathType: 'UNDECIDED',
        travelRecommendation: 'INDIA_TRAVEL_REQUIRED',
      })
    ).toEqual({
      nextStatus: 'PRE_OP_CLEARANCE',
      nextCarePathType: 'DIAGNOSTIC_EVALUATION',
      autoAdvanced: true,
    });
  });

  it('honors explicit SURGICAL_PROCEDURE or NON_SURGICAL_CARE track when India travel is recommended', () => {
    expect(
      resolveDoctorTravelDecision({
        currentStatus: 'INQUIRY_RECEIVED',
        currentCarePathType: 'UNDECIDED',
        travelRecommendation: 'INDIA_TRAVEL_REQUIRED',
        recommendedCarePath: 'SURGICAL_PROCEDURE',
      })
    ).toEqual({
      nextStatus: 'PRE_OP_CLEARANCE',
      nextCarePathType: 'SURGICAL_PROCEDURE',
      autoAdvanced: true,
    });
  });

  it('switches to SECOND_OPINION without advancing to pre-op when doctor selects REMOTE_ONLY', () => {
    expect(
      resolveDoctorTravelDecision({
        currentStatus: 'UNDER_REVIEW',
        currentCarePathType: 'UNDECIDED',
        travelRecommendation: 'REMOTE_ONLY',
      })
    ).toEqual({
      nextStatus: 'UNDER_REVIEW',
      nextCarePathType: 'SECOND_OPINION',
      autoAdvanced: true,
    });
  });

  it('holds in UNDER_REVIEW when doctor selects NEEDS_MORE_TESTS', () => {
    expect(
      resolveDoctorTravelDecision({
        currentStatus: 'PLAN_CONFIRMED',
        currentCarePathType: 'UNDECIDED',
        travelRecommendation: 'NEEDS_MORE_TESTS',
      })
    ).toEqual({
      nextStatus: 'UNDER_REVIEW',
      nextCarePathType: 'UNDECIDED',
      autoAdvanced: true,
    });
  });

  it('does not auto-advance post-arrival inpatient cases', () => {
    expect(
      resolveDoctorTravelDecision({
        currentStatus: 'IN_TREATMENT',
        currentCarePathType: 'SURGICAL_PROCEDURE',
        travelRecommendation: 'REMOTE_ONLY',
      })
    ).toEqual({
      nextStatus: 'IN_TREATMENT',
      nextCarePathType: 'SURGICAL_PROCEDURE',
      autoAdvanced: false,
    });
  });
});
