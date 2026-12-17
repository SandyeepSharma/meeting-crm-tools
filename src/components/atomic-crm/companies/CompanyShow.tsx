import { ReferenceManyField } from "@/components/admin/reference-many-field";
import { SortButton } from "@/components/admin/sort-button";
import { buttonVariants } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserPlus } from "lucide-react";
import {
  RecordContextProvider,
  ShowBase,
  type ShowBaseProps,
  useListContext,
  useLocaleState,
  useRecordContext,
  useShowContext,
  useTranslate,
} from "ra-core";
import {
  Link,
  Link as RouterLink,
  useLocation,
  useMatch,
  useNavigate,
} from "react-router";

import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { ActivityLog } from "../activity/ActivityLog";
import { Avatar } from "../contacts/Avatar";
import { TagsList } from "../contacts/TagsList";
import { findDealLabel, formatDealCategories } from "../deals/dealUtils";
import { MobileContent } from "../layout/MobileContent";
import MobileHeader from "../layout/MobileHeader";
import { MobileBackButton } from "../misc/MobileBackButton";
import { formatRelativeDate } from "../misc/RelativeDate";
import { Status } from "../misc/Status";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company, Contact, Deal } from "../types";
import { formatMoney } from "../wispr/shared/money";
import {
  AdditionalInfo,
  AddressInfo,
  CompanyAside,
  CompanyInfo,
  ContextInfo,
} from "./CompanyAside";
import { CompanyAvatar } from "./CompanyAvatar";
import { CompanyContactsMobile } from "./CompanyContactsMobile";
import {
  CompanyActivityFeed,
  CompanyFilesTab,
  CompanyMeetingsTab,
  CompanyPeopleTab,
  CompanyPromisesTab,
  CompanyUpsellTab,
  TemperatureDot,
} from "./CompanyWispr";

export const CompanyShow = (props: ShowBaseProps = {}) => {
  const isMobile = useIsMobile();

  return (
    <ShowBase {...props}>
      {isMobile ? <CompanyShowContentMobile /> : <CompanyShowContent />}
    </ShowBase>
  );
};

const CompanyShowContentMobile = () => {
  const translate = useTranslate();
  const { record, isPending } = useShowContext<Company>();
  if (isPending || !record) return null;

  return (
    <>
      <MobileHeader>
        <MobileBackButton to="/" />
        <div className="flex flex-1">
          <Link to="/">
            <h1 className="text-xl font-semibold">
              {translate("resources.companies.forcedCaseName")}
            </h1>
          </Link>
        </div>
      </MobileHeader>

      <MobileContent>
        <div className="mb-6">
          <div className="flex items-center mb-4">
            <CompanyAvatar />
            <div className="mx-3 flex-1">
              <h2 className="text-2xl font-bold">{record.name}</h2>
            </div>
          </div>
        </div>
        <CompanyInfo record={record} />
        <CompanyContactsMobile record={record} />
        <AddressInfo record={record} />
        <ContextInfo record={record} />
        <AdditionalInfo record={record} />
      </MobileContent>
    </>
  );
};

const CompanyShowContent = () => {
  const translate = useTranslate();
  const { companySectors } = useConfigurationContext();
  const { record, isPending } = useShowContext<Company>();
  const navigate = useNavigate();

  // Get tab from URL or default to "activity"
  const tabMatch = useMatch("/companies/:id/show/:tab");
  const currentTab = tabMatch?.params?.tab || "activity";

  const handleTabChange = (value: string) => {
    if (value === currentTab) return;
    if (value === "activity") {
      navigate(`/companies/${record?.id}/show`);
      return;
    }
    navigate(`/companies/${record?.id}/show/${value}`);
  };

  if (isPending || !record) return null;

  const tabs: { value: string; label: string }[] = [
    { value: "activity", label: translate("crm.common.activity") },
    { value: "people", label: record.people_talked_to ? `People (${record.people_talked_to})` : "People" },
    { value: "contacts", label: record.nb_contacts ? `Contacts (${record.nb_contacts})` : "Contacts" },
    { value: "meetings", label: record.nb_meetings ? `Meetings (${record.nb_meetings})` : "Meetings" },
    { value: "deals", label: record.nb_deals ? `Deals (${record.nb_deals})` : "Deals" },
    { value: "promises", label: record.late_count ? `Promises (${record.late_count} late)` : "Promises" },
    { value: "upsell", label: "Upsell" },
    { value: "files", label: "Files" },
  ];
  const sector = companySectors.find((s) => s.value === record.sector)?.label;

  return (
    <div className="mx-auto flex max-w-[1240px] pb-8 gap-8">
      <div className="flex-1 min-w-0 flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <CompanyAvatar />
          <div className="min-w-0 flex-1">
            <h1 className="page-title text-ink">{record.name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
              {sector && <span>{sector}</span>}
              <TemperatureDot company={record} />
              {record.days_in_pipeline != null && (
                <span className="text-ink-3">{`${record.days_in_pipeline} days in pipeline`}</span>
              )}
            </div>
          </div>
        </div>
        <Tabs value={currentTab} onValueChange={handleTabChange}>
          <TabsList variant="line" className="w-full flex-wrap justify-start gap-1 border-b border-hairline">
            {tabs.map((t) => (
              <TabsTrigger
                key={t.value}
                value={t.value}
                className="flex-none px-2 text-[13px]"
              >
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="activity" className="pt-1">
            <CompanyActivityFeed company={record} />
            <div className="eyebrow mb-1 mt-6">CRM changes</div>
            <ActivityLog companyId={record.id} context="company" />
          </TabsContent>
          <TabsContent value="people" className="pt-1">
            <CompanyPeopleTab company={record} />
          </TabsContent>
          <TabsContent value="contacts">
            {record.nb_contacts ? (
              <ReferenceManyField
                reference="contacts_summary"
                target="company_id"
                sort={{ field: "last_name", order: "ASC" }}
              >
                <div className="flex flex-col gap-4">
                  <div className="flex flex-row justify-end space-x-2 mt-1">
                    {!!record.nb_contacts && (
                      <SortButton
                        fields={["last_name", "first_name", "last_seen"]}
                      />
                    )}
                    <CreateRelatedContactButton />
                  </div>
                  <ContactsIterator />
                </div>
              </ReferenceManyField>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex flex-row justify-end space-x-2 mt-1">
                  <CreateRelatedContactButton />
                </div>
              </div>
            )}
          </TabsContent>
          <TabsContent value="meetings" className="pt-1">
            <CompanyMeetingsTab company={record} />
          </TabsContent>
          <TabsContent value="deals">
            {record.nb_deals ? (
              <ReferenceManyField
                reference="deals"
                target="company_id"
                sort={{ field: "name", order: "ASC" }}
              >
                <DealsIterator />
              </ReferenceManyField>
            ) : (
              <div className="py-6 text-[13px] text-ink-3">No deals yet.</div>
            )}
          </TabsContent>
          <TabsContent value="promises" className="pt-1">
            <CompanyPromisesTab company={record} />
          </TabsContent>
          <TabsContent value="upsell" className="pt-1">
            <CompanyUpsellTab company={record} />
          </TabsContent>
          <TabsContent value="files" className="pt-1">
            <CompanyFilesTab company={record} />
          </TabsContent>
        </Tabs>
      </div>
      <CompanyAside />
    </div>
  );
};

const ContactsIterator = () => {
  const translate = useTranslate();
  const [locale = "en"] = useLocaleState();
  const location = useLocation();
  const { data: contacts, error, isPending } = useListContext<Contact>();

  if (isPending || error) return null;

  return (
    <div className="pt-0">
      {contacts.map((contact) => (
        <RecordContextProvider key={contact.id} value={contact}>
          <div className="p-0 text-sm">
            <RouterLink
              to={`/contacts/${contact.id}/show`}
              state={{ from: location.pathname }}
              className="flex items-center justify-between hover:bg-muted py-2 transition-colors"
            >
              <div className="mr-4">
                <Avatar />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium">
                  {`${contact.first_name} ${contact.last_name}`}
                </div>
                <div className="text-sm text-muted-foreground">
                  {contact.title}
                  {contact.nb_tasks
                    ? ` - ${translate("crm.common.task_count", {
                        smart_count: contact.nb_tasks ?? 0,
                      })}`
                    : ""}
                  &nbsp; &nbsp;
                  <TagsList />
                </div>
              </div>
              {contact.last_seen && (
                <div className="text-right">
                  <div className="text-sm text-muted-foreground">
                    {translate("crm.common.last_activity_with_date", {
                      date: formatRelativeDate(contact.last_seen, locale),
                    })}{" "}
                    <Status status={contact.status} />
                  </div>
                </div>
              )}
            </RouterLink>
          </div>
        </RecordContextProvider>
      ))}
    </div>
  );
};

const CreateRelatedContactButton = () => {
  const translate = useTranslate();
  const company = useRecordContext<Company>();
  return (
    <RouterLink
      to="/contacts/create"
      state={company ? { record: { company_id: company.id } } : undefined}
      className={cn(
        buttonVariants({ variant: "outline", size: "sm" }),
        "h-9 flex items-center gap-2",
      )}
    >
      <UserPlus className="h-4 w-4" />
      {translate("resources.contacts.action.add")}
    </RouterLink>
  );
};

const DealsIterator = () => {
  const translate = useTranslate();
  const [locale = "en"] = useLocaleState();
  const { data: deals, error, isPending } = useListContext<Deal>();
  const { dealStages, dealCategories, currency } = useConfigurationContext();
  if (isPending || error) return null;
  return (
    <div>
      <div>
        {deals.map((deal) => (
          <div key={deal.id} className="p-0 text-sm">
            <RouterLink
              to={`/deals/${deal.id}/show`}
              className="flex items-center justify-between hover:bg-muted py-2 px-4 transition-colors"
            >
              <div className="flex-1 min-w-0">
                <div className="font-medium">{deal.name}</div>
                <div className="text-sm text-muted-foreground">
                  {findDealLabel(dealStages, deal.stage)}
                  {deal.amount != null &&
                    `, ${formatMoney(deal.amount, deal.currency ?? currency)}`}
                  {deal.categories?.length
                    ? `, ${formatDealCategories(dealCategories, deal.categories)}`
                    : ""}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm text-muted-foreground">
                  {translate("crm.common.last_activity_with_date", {
                    date: formatRelativeDate(deal.updated_at, locale),
                  })}{" "}
                </div>
              </div>
            </RouterLink>
          </div>
        ))}
      </div>
    </div>
  );
};
