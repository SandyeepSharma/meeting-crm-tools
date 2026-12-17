// "My filters" block at the top of the People filter sidebar (T29).
import { useListContext } from "ra-core";

import { MyFilters } from "../wispr/filters/MyFilters";
import { bodyToFilter, contactFields, sameFilter, type SavedFilterBody } from "../wispr/filters/filterBuilder";

export const ContactMyFilters = () => {
  const { filterValues, setFilters, displayedFilters } = useListContext();
  const { q: _q, ...values } = (filterValues ?? {}) as Record<string, unknown>;
  void _q;
  return (
    <MyFilters
      resource="contacts"
      fields={contactFields}
      current={{ values }}
      isActive={(body: SavedFilterBody) => sameFilter(filterValues ?? {}, bodyToFilter(contactFields, body))}
      onApply={(body) => setFilters(bodyToFilter(contactFields, body), displayedFilters)}
    />
  );
};
