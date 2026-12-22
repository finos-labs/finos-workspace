import { memo, useCallback, useEffect, useState } from "react";
import {
  isModelParameterValue,
  type ModelParameter,
  type ModelParameterValue,
  useShallowCopilotStore,
} from "~/lib/state/copilot";
import { HintLabel } from "../ds/atoms/HintLabel";
import { Input } from "../ds/atoms/Input";
import {
  SelectContent,
  SelectItem,
  SelectRoot,
  SelectTrigger,
  SelectValue,
} from "../ds/atoms/Select";

const DEFAULT_CHOICE = "__model_default__";

type Change = (key: string, value: ModelParameterValue | undefined) => void;

type ParameterProps<T extends ModelParameter> = {
  parameterKey: string;
  parameter: T;
  value: ModelParameterValue | undefined;
  onChange: Change;
};

function defaultLabel(parameter: ModelParameter): string {
  if (parameter.default === undefined) return "Model default";
  if (parameter.type === "select")
    return `Default (${parameter.options.find((o) => o.value === parameter.default)?.label ?? parameter.default})`;
  return `Default (${parameter.default})`;
}

function ParameterLabel({ parameter }: { parameter: ModelParameter }) {
  return (
    <HintLabel
      tooltip={parameter.description || parameter.label}
      tooltipPosition="top"
      tooltipAlign="start"
      tooltipSideOffset={2}
      className="shrink-0 max-w-[45%] block truncate"
    >
      {parameter.label}
    </HintLabel>
  );
}

const SelectParameter = memo(
  ({
    parameterKey,
    parameter,
    value,
    onChange,
  }: ParameterProps<Extract<ModelParameter, { type: "select" }>>) => {
    const handleChange = useCallback(
      (next: string) =>
        onChange(parameterKey, next === DEFAULT_CHOICE ? undefined : next),
      [onChange, parameterKey],
    );
    return (
      <div className="px-3 py-2 flex items-center justify-between gap-2">
        <ParameterLabel parameter={parameter} />
        <SelectRoot
          value={typeof value === "string" ? value : DEFAULT_CHOICE}
          onValueChange={handleChange}
        >
          <SelectTrigger
            aria-label={parameter.label}
            size="sm"
            className="text-xs w-36 shrink-0"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_CHOICE}>{defaultLabel(parameter)}</SelectItem>
            {parameter.options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </SelectRoot>
      </div>
    );
  },
);

const NumberParameter = memo(
  ({
    parameterKey,
    parameter,
    value,
    onChange,
  }: ParameterProps<Extract<ModelParameter, { type: "number" }>>) => {
    const stored = typeof value === "number" ? String(value) : "";
    const [text, setText] = useState(stored);
    useEffect(() => setText(stored), [stored]);
    const parsed = text.trim() === "" ? undefined : Number(text);
    const invalid = parsed !== undefined && !isModelParameterValue(parameter, parsed);

    const commit = useCallback(() => {
      if (parsed === undefined) {
        if (stored !== "") onChange(parameterKey, undefined);
        return;
      }
      if (!invalid && parsed !== value) onChange(parameterKey, parsed);
    }, [invalid, onChange, parameterKey, parsed, stored, value]);

    const handleKeyDown = useCallback(
      (event: React.KeyboardEvent) => {
        if (event.key === "Enter") commit();
      },
      [commit],
    );

    return (
      <div className="px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <ParameterLabel parameter={parameter} />
          <div className="w-36 shrink-0">
            <Input
              type="number"
              inputMode="decimal"
              aria-label={parameter.label}
              min={parameter.min}
              max={parameter.max}
              step={parameter.step ?? "any"}
              value={text}
              onChange={setText}
              onBlur={commit}
              onKeyDown={handleKeyDown}
              placeholder={defaultLabel(parameter)}
              error={invalid}
              className="text-xs w-full"
            />
          </div>
        </div>
        {invalid && (
          <p role="alert" className="mt-1 text-[11px] text-alert-error">
            {parameter.integer ? "A whole number" : "A number"} from {parameter.min} to{" "}
            {parameter.max}.
          </p>
        )}
      </div>
    );
  },
);

export function ModelParameters({
  agentId,
  modelId,
  parameters,
}: {
  agentId: string;
  modelId: string;
  parameters: Record<string, ModelParameter>;
}) {
  const { values, setModelSettingValue, resetModelSettings } = useShallowCopilotStore(
    (s) => ({
      values: s.modelSettingValues[agentId]?.[modelId],
      setModelSettingValue: s.setModelSettingValue,
      resetModelSettings: s.resetModelSettings,
    }),
  );
  const handleChange = useCallback<Change>(
    (key, value) => setModelSettingValue(agentId, modelId, key, value),
    [agentId, modelId, setModelSettingValue],
  );
  const entries = Object.entries(parameters);
  if (!entries.length) return null;
  const changed = Object.keys(values ?? {}).some((key) => key in parameters);

  return (
    <section
      aria-label="Model settings"
      className="mt-1 pt-1 border-t border-surface-divider"
    >
      <div className="px-3 pt-1 pb-0.5 flex items-center justify-between">
        <span className="text-ds-text-secondary">Model settings</span>
        <button
          type="button"
          onClick={() => resetModelSettings(agentId, modelId)}
          disabled={!changed}
          className="text-xs text-ds-text-link disabled:opacity-40 disabled:cursor-default"
        >
          Reset
        </button>
      </div>
      {entries.map(([key, parameter]) =>
        parameter.type === "select" ? (
          <SelectParameter
            key={key}
            parameterKey={key}
            parameter={parameter}
            value={values?.[key]}
            onChange={handleChange}
          />
        ) : (
          <NumberParameter
            key={key}
            parameterKey={key}
            parameter={parameter}
            value={values?.[key]}
            onChange={handleChange}
          />
        ),
      )}
    </section>
  );
}
