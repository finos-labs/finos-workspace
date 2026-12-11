import CodeBlock from "@theme/CodeBlock";
import { envData, settingsData, webConfigData } from "../Reference/data";
import { InlineText } from "../Reference/prose";
import { composeFile, composeVariables } from "./compose";

const file = () => composeFile({ settings: settingsData.fields, agent: envData.agent, web: webConfigData });

export function ComposeFile() {
  return (
    <CodeBlock language="yaml" title="compose.yaml">
      {file()}
    </CodeBlock>
  );
}

export function ComposeVariables() {
  return (
    <table>
      <thead>
        <tr>
          <th>Variable</th>
          <th>Default</th>
          <th>What it sets</th>
        </tr>
      </thead>
      <tbody>
        {composeVariables(file()).map((variable) => (
          <tr key={variable.name}>
            <td>
              <code>{variable.name}</code>
            </td>
            <td>{variable.required ? "required" : <code>{variable.fallback}</code>}</td>
            <td>
              <InlineText text={variable.description} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
