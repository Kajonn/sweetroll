import { Brush, CircleDot } from "lucide-react";
import {
  CheckField,
  Choices,
  LongTextField,
  NumberField,
  RangeField,
  SelectField,
  TextField,
} from "./Field.tsx";
import { Segments } from "./Segments.tsx";
import type { Stories } from "./stories/story.ts";

export default {
  title: "Field",
  stories: {
    Kinds: () => (
      <>
        <TextField label="Name" defaultValue="Rowan of the Silver Marches" />
        <NumberField label="Strength" defaultValue="14" hint="From 3 to 18" />
        <SelectField label="Playbook" defaultValue="b">
          <option value="a">The Warden</option>
          <option value="b">The one who walks between the worlds and never quite comes back</option>
        </SelectField>
        <LongTextField label="Notes" defaultValue="Owes the ferryman a favor." />
        <CheckField label="Wounded" defaultChecked />
        <Choices label="What it may do" error="Choose at least one.">
          <CheckField label="Read characters" />
          <CheckField label="Read and change characters" />
        </Choices>
        <CheckField label="Show 3D dice" hint="Needs a little more battery." switched defaultChecked />
      </>
    ),
    "Without typing": () => (
      <>
        <RangeField label="Brush" min={2} max={30} defaultValue={8} />
        <RangeField label="Size" min={2} max={30} defaultValue={8} disabled />
        <Segments
          label="What you change"
          value="fog"
          options={[
            { value: "tokens", name: "Tokens", icon: CircleDot },
            { value: "fog", name: "Fog", icon: Brush },
          ]}
          onChange={() => {}}
        />
      </>
    ),
    Refused: () => (
      <>
        <NumberField label="Strength" defaultValue="40" error="Choose a number from 3 to 18." />
        <TextField
          label="Name"
          defaultValue=""
          hint="Everyone in the campaign sees it."
          error="Give a name."
        />
        <TextField label="System version" defaultValue="Ember Trail 1.2.0" disabled />
        <CheckField label="Wounded" disabled />
      </>
    ),
  },
} satisfies Stories;
