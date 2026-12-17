import { Handshake } from "lucide-react";
import { Link } from "react-router";
import {
  useCreatePath,
  useListContext,
  useRecordContext,
  useTranslate,
} from "ra-core";
import { ReferenceManyField } from "@/components/admin/reference-many-field";
import { Card } from "@/components/ui/card";

import { Avatar as ContactAvatar } from "../contacts/Avatar";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company } from "../types";
import { CompanyAvatar } from "./CompanyAvatar";
import { companyPriorities, TemperatureDot } from "./CompanyWispr";
import { shortDate } from "../wispr/shared/dates";

export const CompanyCard = (props: { record?: Company }) => {
  const createPath = useCreatePath();
  const record = useRecordContext<Company>(props);
  const translate = useTranslate();
  const { companySectors } = useConfigurationContext();
  if (!record) return null;

  const sector = companySectors.find((s) => s.value === record.sector);
  const sectorLabel = sector?.label;

  const priority = companyPriorities.find((p) => p.value === record.priority);

  return (
    <Link
      to={createPath({
        resource: "companies",
        id: record.id,
        type: "show",
      })}
      className="no-underline"
    >
      <Card className="h-[208px] flex flex-col justify-between gap-0 p-4 rounded-[14px] border-hairline shadow-soft transition-shadow hover:shadow-lift">
        <div className="flex items-start justify-between gap-2">
          <CompanyAvatar />
          <TemperatureDot company={record} />
        </div>
        <div className="min-w-0">
          <h6 className="truncate text-[14px] font-semibold text-ink">{record.name}</h6>
          <p className="truncate text-[12px] text-ink-3">
            {[sectorLabel, priority && (record.priority === "ideal" || record.priority === "high") ? `${priority.label} priority` : null]
              .filter(Boolean)
              .join(", ")}
          </p>
        </div>
        <div className="flex flex-row w-full items-center justify-between gap-2">
          <div className="flex items-center">
            {record.nb_contacts ? (
              <ReferenceManyField reference="contacts" target="company_id">
                <AvatarGroupIterator />
              </ReferenceManyField>
            ) : (
              <span className="text-[12px] text-ink-3">No people</span>
            )}
          </div>
          {record.nb_deals ? (
            <div className="flex items-center gap-1 text-[12px] text-ink-2">
              <Handshake className="size-3.5 text-ink-3" />
              <span className="num font-medium">{record.nb_deals}</span>
              {translate("resources.deals.name", {
                smart_count: record.nb_deals ?? 0,
                _: "Deal |||| Deals",
              }).toLowerCase()}
            </div>
          ) : null}
        </div>
        <div className="border-t border-hairline pt-2 text-[12px] text-ink-3">
          {record.last_meeting_at
            ? `${new Date(record.last_meeting_at).getTime() > Date.now() ? "Next call" : "Last call"} ${shortDate(record.last_meeting_at)}`
            : "No calls yet"}
          {record.late_count ? (
            <span className="font-semibold text-brand-red">{`, ${record.late_count} late`}</span>
          ) : null}
        </div>
      </Card>
    </Link>
  );
};

const AvatarGroupIterator = () => {
  const { data, total, error, isPending } = useListContext();
  if (isPending || error) return null;

  const MAX_AVATARS = 3;
  return (
    <div className="*:data-[slot=avatar]:ring-background flex -space-x-0.5 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:grayscale-50">
      {data.slice(0, MAX_AVATARS).map((record: any) => (
        <ContactAvatar
          key={record.id}
          record={record}
          width={25}
          height={25}
          title={`${record.first_name} ${record.last_name}`}
        />
      ))}
      {total > MAX_AVATARS && (
        <span
          className="relative flex size-8 shrink-0 overflow-hidden rounded-full w-[25px] h-[25px]"
          data-slot="avatar"
        >
          <span className="bg-muted flex size-full items-center justify-center rounded-full text-[10px]">
            +{total - MAX_AVATARS}
          </span>
        </span>
      )}
    </div>
  );
};
