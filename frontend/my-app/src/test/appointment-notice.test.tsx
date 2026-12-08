import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";

vi.mock("react-i18next", () => ({
  initReactI18next: { type: "3rdParty", init: () => {} },
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { AppointmentNoticeCard } from "../../components/ui/appointment-notice";

describe("AppointmentNoticeCard", () => {
  it("nyitvatartás helyett az előzetes időpont-egyeztetést kéri", () => {
    render(<AppointmentNoticeCard />);
    expect(screen.getByText("appointmentOnly.title")).toBeInTheDocument();
    expect(screen.getByText("appointmentOnly.message")).toBeInTheDocument();
  });

  it("a hívás az első lehetőség, mellette az e-mail", () => {
    render(<AppointmentNoticeCard />);
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "tel:+36208080600",
      "mailto:info@alpha-dent.eu",
    ]);
  });
});
