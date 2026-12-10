export type UserMode = "commuter" | "car" | "motorbike";
export type TimeWindow = "morning_rush" | "midday" | "evening_rush" | "off_peak";
export type ReportType = "accident" | "rain_flood" | "roadworks" | "fare_spike" | "police_check" | "boda_shortcut";

export interface RouteHazard {
  id: string;
  report_type: ReportType;
  verified_fare_kes?: number;
  severity: 1 | 2 | 3;
}

export interface TripEstimateInput {
  mode: UserMode;
  distanceKm: number;
  targetArrival: Date;
  baseFareKes: number;
  liveFareKes?: number;
  currentPetrolPrice: number;
  currentDieselPrice: number;
  baselineDieselPrice: number;
  vehicleKmPerLitre: number;
  fuelType: "petrol" | "diesel";
  hazards: RouteHazard[];
  stageQueueMins?: number;
  now?: Date;
}

export interface TripEstimateOutput {
  window: TimeWindow;
  recommendedEtd: Date;
  estimatedEta: Date;
  durationMinutes: number;
  estimatedCostKes: number;
  fareAdjustmentBadge: string | null;
  activeWarnings: string[];
  shortcutAdvantageMins: number;
}

export function detectTimeWindow(date: Date): TimeWindow {
  const mins = date.getHours() * 60 + date.getMinutes();
  if (mins >= 300 && mins < 480) return "morning_rush";
  if (mins >= 690 && mins < 870) return "midday";
  if (mins >= 945 && mins < 1140) return "evening_rush";
  return "off_peak";
}

const speeds: Record<UserMode, Record<TimeWindow, number>> = {
  commuter: { morning_rush: 16, midday: 26, evening_rush: 14, off_peak: 32 },
  car: { morning_rush: 18, midday: 28, evening_rush: 15, off_peak: 36 },
  motorbike: { morning_rush: 32, midday: 38, evening_rush: 30, off_peak: 42 },
};

export function calculateMultiModalTrip(input: TripEstimateInput): TripEstimateOutput {
  if (!Number.isFinite(input.distanceKm) || input.distanceKm <= 0) throw new RangeError("Distance must be greater than zero.");
  const window = detectTimeWindow(input.targetArrival);
  const warnings: string[] = [];
  let effectiveSpeed = speeds[input.mode][window];
  let hazardDelay = 0;
  let shortcutAdvantageMins = 0;
  const raining = input.hazards.some((hazard) => hazard.report_type === "rain_flood");

  for (const hazard of input.hazards) {
    switch (hazard.report_type) {
      case "accident":
        hazardDelay += input.mode === "motorbike" ? 4 : 12 * hazard.severity;
        warnings.push("Accident reported ahead — expect a bottleneck.");
        break;
      case "rain_flood":
        hazardDelay += input.mode === "motorbike" ? 10 : 8;
        if (input.mode === "motorbike") {
          effectiveSpeed *= 0.72;
          warnings.push("Rain alert: unpaved shortcuts are disabled for rider safety.");
        } else warnings.push("Rain and flooding may slow this corridor.");
        break;
      case "roadworks":
        hazardDelay += input.mode === "motorbike" ? 3 : 9;
        warnings.push("Active roadworks — expect single-lane merging.");
        break;
      case "fare_spike":
        warnings.push("A fare change has been reported on this route.");
        break;
      case "police_check":
        warnings.push("Police or county enforcement reported ahead.");
        break;
      case "boda_shortcut":
        if (input.mode === "motorbike" && !raining) shortcutAdvantageMins += 8;
        break;
    }
  }

  const queueDelay = input.mode === "commuter" ? (input.stageQueueMins ?? (window === "off_peak" ? 3 : 12)) : 0;
  const driveMins = (input.distanceKm / Math.max(6, effectiveSpeed)) * 60;
  const durationMinutes = Math.max(5, Math.round(driveMins + queueDelay + hazardDelay - shortcutAdvantageMins));
  const now = input.now ?? new Date();
  let recommendedEtd = new Date(input.targetArrival.getTime() - durationMinutes * 60_000);
  let estimatedEta = input.targetArrival;
  if (recommendedEtd < now) {
    recommendedEtd = now;
    estimatedEta = new Date(now.getTime() + durationMinutes * 60_000);
  }

  let estimatedCostKes: number;
  let fareAdjustmentBadge: string | null = null;
  if (input.mode === "commuter") {
    const liveFare = input.hazards.find((hazard) => hazard.report_type === "fare_spike" && hazard.verified_fare_kes != null)?.verified_fare_kes ?? input.liveFareKes;
    const peakBump = window === "morning_rush" || window === "evening_rush" ? 20 : 0;
    const dieselDelta = input.currentDieselPrice - input.baselineDieselPrice;
    const fuelStep = dieselDelta >= 10 ? (input.distanceKm > 15 ? 20 : 10) : dieselDelta >= 5 ? 10 : 0;
    estimatedCostKes = liveFare ?? input.baseFareKes + peakBump + fuelStep;
    if (liveFare != null) fareAdjustmentBadge = input.liveFareKes != null ? "LIVE TRANSIT FARE" : "LIVE STAGE VERIFIED";
    else if (fuelStep > 0) fareAdjustmentBadge = `+KES ${fuelStep} FUEL ADJ`;
  } else {
    const pumpPrice = input.fuelType === "diesel" ? input.currentDieselPrice : input.currentPetrolPrice;
    const idlePenalty = effectiveSpeed < 16 ? 1.22 : 1;
    estimatedCostKes = Math.round((input.distanceKm / Math.max(4, input.vehicleKmPerLitre)) * idlePenalty * pumpPrice);
    if (idlePenalty > 1) fareAdjustmentBadge = "+22% GRIDLOCK IDLE BURN";
  }

  return { window, recommendedEtd, estimatedEta, durationMinutes, estimatedCostKes, fareAdjustmentBadge, activeWarnings: [...new Set(warnings)], shortcutAdvantageMins };
}
