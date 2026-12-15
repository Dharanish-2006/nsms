import { describe, expect, it, vi } from "vitest";
import { listMachines, reportsAnalytics } from "./engine";

const saveSpy = vi.fn();

vi.mock("jspdf", async () => {
  const actual = await vi.importActual("jspdf");
  const RealJsPDF = actual.jsPDF;
  function JsPdfSpy(...args) {
    const instance = new RealJsPDF(...args);
    instance.save = saveSpy;
    return instance;
  }
  return { ...actual, jsPDF: JsPdfSpy };
});

describe("mock reports analytics", () => {
  it("produces all six pictorial analytics sections across ranges", () => {
    for (const range of ["today", "yesterday", "last7", "month"]) {
      const data = reportsAnalytics("Plant 1", range, "sheller-1");
      expect(data.range).toBe(range);
      expect(data.machines.length).toBeGreaterThanOrEqual(4);
      expect(data.totals.totalKwh).toBeGreaterThan(0);
      expect(data.totals.totalIdleSec).toBeGreaterThan(0);
      expect(data.totals.totalProblems).toBeGreaterThan(0);
      expect(data.problemTimeline.length).toBeGreaterThan(0);

      const sheller = data.machines.find((m) => m.machineId === "sheller-1");
      expect(sheller.loadBands.available).toBe(true);
      expect(sheller.peakDemandKva).toBeGreaterThan(0);

      const sortex = data.machines.find((m) => m.type === "sortex");
      expect(sortex.peakDemandKva).toBeNull();
      expect(sortex.problemCount).toBe(0);

      expect(data.selectedMachine.machineId).toBe("sheller-1");
      expect(data.selectedMachine.kvaDemand.series.length).toBeGreaterThan(0);
    }
  });

  it("handles non-motor selection gracefully", () => {
    const data = reportsAnalytics("Plant 1", "today", "sortex-1");
    expect(data.selectedMachine.type).toBe("sortex");
    expect(data.selectedMachine.insight.tone).toBe("idle");
  });

  it("generates a PDF with analytics charts without throwing", async () => {
    saveSpy.mockClear();
    const { downloadReportPdf } = await import("../../lib/reportPdf");
    const { machines, serverTime } = listMachines("Plant 1");
    const analytics = reportsAnalytics("Plant 1", "today", machines[0].id);

    await downloadReportPdf({
      machines,
      analytics,
      now: serverTime,
      period: "today",
      filename: "test-report.pdf",
    });
    expect(saveSpy).toHaveBeenCalledWith("test-report.pdf");
  });
});
