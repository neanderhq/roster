import { policies } from "@/lib/authz/policies";
import { authorizedRoute } from "@/lib/authz/wrap";

const TEMPLATE = `email,full_name,job_title,department,manager_email,role,annual_allowance,opening_balance
ada.lovelace@roster.test,Ada Lovelace,Engineering Lead,Engineering,,manager,25,0
alan.turing@roster.test,Alan Turing,Mathematician,Engineering,ada.lovelace@roster.test,employee,25,0
`;

export const GET = authorizedRoute(policies.manageStaff, async () =>
  new Response(TEMPLATE, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="roster-staff-template.csv"',
      "Cache-Control": "no-store",
    },
  }),
);
