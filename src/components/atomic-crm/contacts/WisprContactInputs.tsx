// Wispr CRM fields on the person form (PRD 9.2) and the template "More fields" (PRD 12).
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { AutocompleteInput } from "@/components/admin/autocomplete-input";
import { DateInput } from "@/components/admin/date-input";
import { NumberInput } from "@/components/admin/number-input";
import { ReferenceInput } from "@/components/admin/reference-input";
import { SelectInput } from "@/components/admin/select-input";
import { TextInput } from "@/components/admin/text-input";

import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Contact } from "../types";
import type { CustomFieldDef } from "../wispr/defaultConfig";

const contactName = (c: Contact) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim();

export const ContactRelationshipInputs = () => {
  const { wispr } = useConfigurationContext();
  return (
    <div className="flex flex-col gap-4">
      <h6 className="text-lg font-semibold">Relationship</h6>
      <div className="grid grid-cols-2 gap-3">
        <SelectInput
          source="importance"
          label="Importance"
          choices={wispr.importanceLevels}
          optionValue="value"
          optionText="label"
          helperText={false}
          emptyText="Not set"
        />
        <SelectInput
          source="relationship_type"
          label="Relationship"
          choices={wispr.relationshipTypes}
          optionValue="value"
          optionText="label"
          helperText={false}
          emptyText="Not set"
        />
      </div>
      <TextInput
        source="relation_note"
        label="How we know each other"
        multiline
        helperText={false}
      />
      <ReferenceInput source="introduced_by_contact_id" reference="contacts" perPage={20}>
        <AutocompleteInput
          label="Introduced by"
          optionText={contactName}
          helperText={false}
        />
      </ReferenceInput>
      <div className="grid grid-cols-2 gap-3">
        <DateInput source="first_contact_date" label="First contact" helperText={false} />
        <DateInput source="next_follow_up" label="Next follow-up" helperText={false} />
        <DateInput source="last_follow_up" label="Last follow-up" helperText={false} />
        <TextInput source="city" label="City" helperText={false} />
      </div>
      <TextInput source="language" label="Language (for messages to them)" helperText={false} />
    </div>
  );
};

/** Custom fields from the industry template, stored in the `custom` jsonb column. */
export const CustomFieldsInputs = ({
  fields: given,
  defaultOpen = false,
}: {
  fields?: CustomFieldDef[];
  defaultOpen?: boolean;
}) => {
  const { wispr } = useConfigurationContext();
  const fields = given ?? wispr.customFields ?? [];
  const [open, setOpen] = useState(defaultOpen);
  if (!fields.length) return null;
  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 text-left text-lg font-semibold"
        aria-expanded={open}
      >
        More fields
        <ChevronDown className={`size-4 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="grid grid-cols-2 gap-3">
          {fields.map((f) =>
            f.type === "number" ? (
              <NumberInput key={f.key} source={`custom.${f.key}`} label={f.label} helperText={false} />
            ) : f.type === "date" ? (
              <DateInput key={f.key} source={`custom.${f.key}`} label={f.label} helperText={false} />
            ) : (
              <TextInput key={f.key} source={`custom.${f.key}`} label={f.label} helperText={false} />
            ),
          )}
        </div>
      )}
    </div>
  );
};
