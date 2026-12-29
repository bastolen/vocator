import { createContext, useState } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router';

/** Whether a dialog with an address of its own is open over the page. */
export const Covered = createContext(false);

/**
 * A form can have an address of its own, such as `/contacts/new`, and still open as a dialog over the
 * page where someone was. The step in the history then remembers that page. Someone who opens or
 * reloads the address itself gets the form as a page.
 */
export function useOver() {
  const place = useLocation();
  // The browser keeps the step when someone reloads.
  const [first] = useState(place.key);
  const under: Location | undefined = place.key === first ? undefined : place.state?.under;
  return { page: under ?? place, isOver: Boolean(under) };
}

/** Opens an address over the page that is there now. */
export function useOpenOver() {
  const under = useLocation();
  const navigate = useNavigate();
  return (to: string) => navigate(to, { state: { under } });
}

/** Goes back to the page under it, just as it was. Without one it goes to `instead`. */
export function useCloseOver(instead: string) {
  const { state } = useLocation();
  const navigate = useNavigate();
  return () => void (state?.under ? navigate(-1) : navigate(instead, { replace: true }));
}
