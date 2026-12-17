import type { Identifier } from "ra-core";
import { useGetList, useGetOne } from "ra-core";
import { Link } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";

import type { Company, Contact } from "../../types";
import { shortDate } from "./dates";
import { Avatarish, SectionLabel } from "./ui";

export const CompanyCard = ({ companyId }: { companyId: Identifier }) => {
  const { data: company, isPending } = useGetOne<Company>("companies", {
    id: companyId,
  });
  const { data: people } = useGetList<Contact>("contacts", {
    pagination: { page: 1, perPage: 20 },
    filter: { company_id: companyId },
  });
  if (isPending || !company) return <Skeleton className="m-5 h-24" />;
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-col gap-2">
        <Avatarish name={company.name} size={48} className="rounded-xl" />
        <Link
          to={`/companies/${company.id}/show`}
          className="section-title text-ink no-underline hover:underline"
        >
          {company.name}
        </Link>
        <div className="text-[13px] text-ink-2">{company.description}</div>
        <div className="text-[12px] text-ink-3">
          {company.nb_meetings ?? 0} meetings
          {company.last_meeting_at ? `, last on ${shortDate(company.last_meeting_at)}` : ""}
        </div>
      </div>
      {people && people.length > 0 && (
        <div>
          <SectionLabel>People</SectionLabel>
          <ul className="flex flex-col gap-1.5">
            {people.map((p) => (
              <li key={p.id} className="flex items-center gap-2 text-[13px]">
                <Avatarish name={`${p.first_name} ${p.last_name}`} size={20} />
                <Link to={`/contacts/${p.id}/show`} className="text-ink no-underline hover:underline">
                  {p.first_name} {p.last_name}
                </Link>
                <span className="text-ink-3">{p.title}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
