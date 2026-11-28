/** Customer pages always use the dark "Midnight Luxe" look, whatever the device theme. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <div className="dark luxe min-h-svh bg-background text-foreground">{children}</div>;
}
