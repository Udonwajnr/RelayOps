/** Rendered anew for each page, so the entrance animation plays on navigation. */
export default function PageTransition({ children }) {
  return <div className="page-enter">{children}</div>;
}
