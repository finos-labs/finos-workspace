import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ModelParameters } from "~/components/AI/ModelParameters";
import {
  type ModelParameter,
  modelSettingsPayload,
  useCopilotStore,
} from "~/lib/state/copilot";

vi.mock("~/components/ds/atoms/Select", () => ({
  SelectRoot: ({
    children,
    value,
    onValueChange,
  }: {
    children: ReactNode;
    value: string;
    onValueChange: (v: string) => void;
  }) => (
    <div data-testid="select-root" data-value={value}>
      {children}
      <input
        aria-label="choose"
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
      />
    </div>
  ),
  SelectTrigger: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
    <div data-testid={`option-${value}`}>{children}</div>
  ),
}));

const parameters: Record<string, ModelParameter> = {
  temperature: { type: "number", label: "Temperature", min: 0, max: 2, step: 0.1 },
  thinking: {
    type: "select",
    label: "Thinking",
    options: [
      { label: "On", value: "on" },
      { label: "Off", value: "off" },
    ],
  },
};

const values = () => useCopilotStore.getState().modelSettingValues.agent?.["model-a"];

function show() {
  render(<ModelParameters agentId="agent" modelId="model-a" parameters={parameters} />);
}

describe("the model settings in the settings menu", () => {
  beforeEach(() => useCopilotStore.setState({ modelSettingValues: {} }));

  it("start on the model's own defaults", () => {
    show();
    expect(screen.getByLabelText("Temperature")).toHaveValue(null);
    expect(screen.getByLabelText("Temperature")).toHaveAttribute(
      "placeholder",
      "Model default",
    );
    expect(screen.getByTestId("option-__model_default__")).toHaveTextContent(
      "Model default",
    );
    expect(screen.getByRole("button", { name: "Reset" })).toBeDisabled();
  });

  it("keep a value within the bounds for this model, and Reset clears them", () => {
    show();
    const input = screen.getByLabelText("Temperature");
    fireEvent.change(input, { target: { value: "0.4" } });
    fireEvent.blur(input);
    fireEvent.change(screen.getByLabelText("choose"), { target: { value: "off" } });
    expect(values()).toEqual({ temperature: 0.4, thinking: "off" });

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(values()).toBeUndefined();
    expect(screen.getByLabelText("Temperature")).toHaveValue(null);
  });

  it("refuse a value out of bounds and say what fits", () => {
    show();
    const input = screen.getByLabelText("Temperature");
    fireEvent.change(input, { target: { value: "3" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByRole("alert")).toHaveTextContent("A number from 0 to 2.");
    expect(values()).toBeUndefined();
  });

  it("go back to the model's default when a field is emptied or Model default is picked", () => {
    useCopilotStore.setState({
      modelSettingValues: { agent: { "model-a": { temperature: 1, thinking: "on" } } },
    });
    show();
    const input = screen.getByLabelText("Temperature");
    expect(input).toHaveValue(1);
    fireEvent.change(input, { target: { value: "" } });
    fireEvent.blur(input);
    fireEvent.change(screen.getByLabelText("choose"), {
      target: { value: "__model_default__" },
    });
    expect(values()).toEqual({});
  });

  it("are kept per model", () => {
    const { setModelSettingValue } = useCopilotStore.getState();
    setModelSettingValue("agent", "model-a", "temperature", 0.2);
    setModelSettingValue("agent", "model-b", "temperature", 1.2);
    expect(useCopilotStore.getState().modelSettingValues).toEqual({
      agent: { "model-a": { temperature: 0.2 }, "model-b": { temperature: 1.2 } },
    });
  });
});

describe("the model settings a question carries", () => {
  const copilot = {
    id: "agent",
    name: "Agent",
    description: "",
    endpoints: {},
    model_settings: {
      "model-a": {
        ...parameters,
        max_output_tokens: {
          type: "number",
          label: "Max",
          min: 256,
          max: 4096,
          integer: true,
          default: 1024,
        },
      },
    },
  } as Parameters<typeof modelSettingsPayload>[0];

  it("are the values that fit the model's declared parameters, with their declared defaults", () => {
    expect(
      modelSettingsPayload(copilot, "model-a", {
        temperature: 0.5,
        thinking: "off",
        top_p: 0.3,
      }),
    ).toEqual({ temperature: 0.5, thinking: "off", max_output_tokens: 1024 });
    expect(
      modelSettingsPayload(copilot, "model-a", { max_output_tokens: 300.5 }),
    ).toEqual({ max_output_tokens: 1024 });
    expect(
      modelSettingsPayload(copilot, "model-b", { temperature: 0.5 }),
    ).toBeUndefined();
  });
});
