# 0015: Profiles in a drawer, and profile pictures

Status: accepted (2026-12-30)

## Profile drawer

A person opened from inside the app shows in a drawer over the page they were opened from. The drawer is an
intercepted route (`app/(app)/@drawer/(.)directory/[personId]`), so it has the address of the profile's own page:
Back closes it, and a reload or a shared link opens the full page. Both render `ProfileBody`.

- One drawer at a time. A manager or report opened from a profile replaces it, with a Back button. A profile opened
  from a leave request takes the place of the request, and Back brings the request back.
- Editing happens inside the same drawer (`?open=edit`). Closing asks first when something was typed.
- While a drawer has the address, the page behind keeps its own path and search (`page` in `components/app/view.tsx`).

## Pictures

- `staff_pictures` holds one JPEG of 256 by 256 pixels for a person, apart from `staff`, which every page reads.
- The browser draws the chosen file anew, which drops everything but the picture and turns sideways photos upright.
  The server does not trust that: `cleanPicture` accepts only a JPEG of that size and copies only the parts that draw it.
- The person and HR change a picture. A manager does not. Changes are in the audit log, without the picture.
- `/api/avatar/<id>` answers signed-in people only. People who have not joined or have left are visible to HR only,
  like the rest of their record. Deactivating keeps the picture; removing the person deletes it.
- The business export has `staff_pictures.csv`, and a restore brings the pictures back. The import of people has no picture column.
