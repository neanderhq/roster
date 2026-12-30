"use client";

import { useState, type ReactNode } from "react";
import { Loader2, MoreHorizontal, RefreshCw, Info } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { toast } from "sonner";
import { StatusBadge, type LeaveStatus } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const STATUSES: LeaveStatus[] = ["pending", "approved", "rejected", "withdrawn", "cancelled"];

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-4">
      <h2 id={id} className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function State({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

export function Gallery() {
  const [loading, setLoading] = useState(false);
  const [range, setRange] = useState<DateRange | undefined>();

  function fakeSave() {
    setLoading(true);
    setTimeout(() => setLoading(false), 1200);
  }

  return (
    <main className="mx-auto max-w-[1200px] space-y-10 px-4 py-8">
      <header className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">UI gallery</h1>
        <p className="text-sm text-muted-foreground">
          Every primitive in its default, hover, focus, disabled, loading, empty and error states.
          Development only.
        </p>
      </header>

      <Section id="buttons" title="Buttons">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <State label="Variants">
            <div className="flex flex-wrap gap-2">
              <Button>Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
            </div>
          </State>
          <State label="Disabled">
            <div className="flex flex-wrap gap-2">
              <Button disabled>Primary</Button>
              <Button variant="outline" disabled>Outline</Button>
            </div>
          </State>
          <State label="Loading (press to try)">
            <Button onClick={fakeSave} disabled={loading} aria-busy={loading}>
              {loading && <Loader2 aria-hidden data-loader="spin" />}
              {loading ? "Saving…" : "Save changes"}
            </Button>
          </State>
          <State label="Hover and keyboard focus">
            <p className="text-sm">Hover or Tab onto any control: fields get a darker edge, buttons a line underneath.</p>
          </State>
        </div>
      </Section>

      <Section id="forms" title="Form controls">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <State label="Default">
            <div className="space-y-2">
              <Label htmlFor="g-name">Full name</Label>
              <Input id="g-name" placeholder="Ana Example" />
            </div>
          </State>
          <State label="Disabled">
            <div className="space-y-2">
              <Label htmlFor="g-disabled">Work email</Label>
              <Input id="g-disabled" value="ana@roster.test" disabled readOnly />
            </div>
          </State>
          <State label="Error">
            <div className="space-y-2">
              <Label htmlFor="g-error">Start date</Label>
              <Input id="g-error" defaultValue="31/02/2027" aria-invalid="true" aria-describedby="g-error-msg" />
              <p id="g-error-msg" role="alert" className="text-sm text-destructive">
                That date does not exist.
              </p>
            </div>
          </State>
          <State label="Textarea">
            <div className="space-y-2">
              <Label htmlFor="g-note">Private note</Label>
              <Textarea id="g-note" placeholder="Visible only to you, your manager and HR" />
            </div>
          </State>
          <State label="Select">
            <div className="space-y-2">
              <Label htmlFor="g-role">Role</Label>
              <Select defaultValue="employee">
                <SelectTrigger id="g-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="employee">Employee</SelectItem>
                  <SelectItem value="manager">Manager</SelectItem>
                  <SelectItem value="hr_admin">HR admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </State>
          <State label="Checkbox">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox id="g-c1" defaultChecked />
                <Label htmlFor="g-c1">Send invitations</Label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox id="g-c2" disabled />
                <Label htmlFor="g-c2">Disabled option</Label>
              </div>
            </div>
          </State>
        </div>
      </Section>

      <Section id="status" title="Status badges">
        <div className="flex flex-wrap items-center gap-2">
          {STATUSES.map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
          <Badge>Default</Badge>
          <Badge variant="outline">Outline</Badge>
        </div>
      </Section>

      <Section id="cards" title="Cards and states">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader>
              <CardDescription>Available</CardDescription>
              <CardTitle className="text-3xl">18 days</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">Default</CardContent>
          </Card>
          <Card aria-busy="true">
            <CardHeader>
              <span className="sr-only">Loading balance</span>
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-8 w-28" />
            </CardHeader>
            <CardContent><Skeleton className="h-4 w-full" /></CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">No requests yet</CardTitle>
              <CardDescription>Your leave requests will appear here.</CardDescription>
            </CardHeader>
            <CardContent><Button size="sm">Request leave</Button></CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base text-destructive">Could not load balance</CardTitle>
              <CardDescription>Check your connection and try again.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button size="sm" variant="outline"><RefreshCw aria-hidden /> Retry</Button>
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section id="table" title="Table">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Dates</TableHead>
              <TableHead>Working days</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>1–5 Mar 2027</TableCell>
              <TableCell>4</TableCell>
              <TableCell><StatusBadge status="approved" /></TableCell>
            </TableRow>
            <TableRow>
              <TableCell>7–11 Jun 2027</TableCell>
              <TableCell>5</TableCell>
              <TableCell><StatusBadge status="pending" /></TableCell>
            </TableRow>
            <TableRow>
              <TableCell colSpan={3} className="text-center text-muted-foreground">
                Empty state: no more requests.
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </Section>

      <Section id="tabs" title="Tabs and separator">
        <Tabs defaultValue="mine">
          <TabsList>
            <TabsTrigger value="mine">My leave</TabsTrigger>
            <TabsTrigger value="team">Team</TabsTrigger>
          </TabsList>
          <TabsContent value="mine" className="text-sm">Your own requests.</TabsContent>
          <TabsContent value="team" className="text-sm">Your team&apos;s approved absences.</TabsContent>
        </Tabs>
        <Separator />
      </Section>

      <Section id="overlays" title="Dialogs, menus and overlays">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild><Button variant="outline">Dialog</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Edit request</DialogTitle>
                <DialogDescription>Changing the dates sends the request for approval again.</DialogDescription>
              </DialogHeader>
              <DialogFooter><Button>Save</Button></DialogFooter>
            </DialogContent>
          </Dialog>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button variant="destructive">Confirm dialog</Button></AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Cancel Ana&apos;s leave?</AlertDialogTitle>
                <AlertDialogDescription>1–5 Mar 2027 (4 days). This cannot be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep leave</AlertDialogCancel>
                <AlertDialogAction>Cancel leave</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Sheet>
            <SheetTrigger asChild><Button variant="outline">Sheet</Button></SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Menu</SheetTitle>
                <SheetDescription>Navigation for small screens.</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Row actions"><MoreHorizontal aria-hidden /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Edit</DropdownMenuItem>
              <DropdownMenuItem>Withdraw</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover>
            <PopoverTrigger asChild><Button variant="outline">Popover</Button></PopoverTrigger>
            <PopoverContent className="text-sm">Used = 4 (1–5 Mar, 1 holiday)</PopoverContent>
          </Popover>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="About balances"><Info aria-hidden /></Button>
            </TooltipTrigger>
            <TooltipContent>Pending days are reserved</TooltipContent>
          </Tooltip>
          <Button variant="secondary" onClick={() => toast.success("Request submitted")}>Success toast</Button>
          <Button variant="secondary" onClick={() => toast.error("Could not save: someone else changed this")}>
            Error toast
          </Button>
        </div>
      </Section>

      <Section id="calendar" title="Calendar">
        <Calendar
          mode="range"
          selected={range}
          onSelect={setRange}
          weekStartsOn={1}
          className="rounded-lg border border-(--edge)"
        />
      </Section>
    </main>
  );
}
