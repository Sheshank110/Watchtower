'use client';

import * as React from 'react';
import { BarChart3, Download, FilePlus2, RefreshCw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnalyticsSummaryDto, Permissions, ReportFormat } from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

interface SavedReportItem {
  id: string;
  title: string;
  reportType: string;
  timeRangePreset: string;
  rangeStart: string;
  rangeEnd: string;
  timezone: string;
  createdAt: string;
}

export default function ReportsPage() {
  const { activeOrganization, hasPermission } = useAuth();
  const canWrite = hasPermission(Permissions.MONITOR_WRITE);

  const [preset, setPreset] = React.useState<'24h' | '7d' | '30d' | '90d'>('7d');
  const [timezone, setTimezone] = React.useState('UTC');
  const [analytics, setAnalytics] = React.useState<AnalyticsSummaryDto | null>(null);
  const [reports, setReports] = React.useState<SavedReportItem[]>([]);
  const [reportTitle, setReportTitle] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const loadAnalytics = React.useCallback(async () => {
    if (!activeOrganization) return;
    setIsLoading(true);
    setError(null);
    try {
      const [agg, list] = await Promise.all([
        apiRequest<AnalyticsSummaryDto>(
          `/organizations/${activeOrganization.id}/analytics?preset=${preset}&timezone=${encodeURIComponent(timezone)}`,
          { organizationId: activeOrganization.id },
        ),
        apiRequest<SavedReportItem[]>(
          `/organizations/${activeOrganization.id}/reports`,
          { organizationId: activeOrganization.id },
        ),
      ]);
      setAnalytics(agg);
      setReports(list);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load analytics');
    } finally {
      setIsLoading(false);
    }
  }, [activeOrganization, preset, timezone]);

  React.useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleGenerateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrganization || !reportTitle.trim()) return;
    try {
      await apiRequest(`/organizations/${activeOrganization.id}/reports`, {
        method: 'POST',
        organizationId: activeOrganization.id,
        body: JSON.stringify({
          title: reportTitle.trim(),
          reportType: 'UPTIME_SUMMARY',
          preset,
          timezone,
        }),
      });
      setReportTitle('');
      await loadAnalytics();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate report');
    }
  };

  const handleDownload = async (reportId: string, format: ReportFormat) => {
    if (!activeOrganization) return;
    const res = await fetch(
      `${API_BASE_URL}/organizations/${activeOrganization.id}/reports/${reportId}/export?format=${format}`,
      {
        credentials: 'include',
        headers: { 'X-Organization-Id': activeOrganization.id },
      },
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `watchtower-report-${reportId.slice(0, 8)}.${format.toLowerCase()}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <BarChart3 className="h-6 w-6 text-primary" /> Historical Analytics &amp; Reports
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Aggregated check reliability, MTTA, MTTR, and exportable CSV/PDF reports from real stored probe samples.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as '24h' | '7d' | '30d' | '90d')}
            aria-label="Time filter"
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
          </select>
          <Input
            className="w-28 h-9"
            aria-label="Timezone"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
          />
          <Button variant="outline" size="sm" onClick={() => void loadAnalytics()}>
            <RefreshCw className="h-4 w-4 mr-1.5" /> Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {isLoading || !analytics ? (
        <Skeleton className="h-56 w-full" />
      ) : (
        <>
          <div className="rounded-lg border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
            <strong className="text-foreground">Methodology Note:</strong> {analytics.methodologyNote}
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Website Sample Uptime</CardDescription>
                <CardTitle className="text-xl">
                  {analytics.websiteUptimePercent !== null ? `${analytics.websiteUptimePercent}%` : 'No data'}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>API Sample Uptime</CardDescription>
                <CardTitle className="text-xl">
                  {analytics.apiUptimePercent !== null ? `${analytics.apiUptimePercent}%` : 'No data'}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Server / App Availability</CardDescription>
                <CardTitle className="text-xl">
                  {analytics.serverAvailabilityPercent !== null
                    ? `${analytics.serverAvailabilityPercent}%`
                    : analytics.applicationAvailabilityPercent !== null
                      ? `${analytics.applicationAvailabilityPercent}%`
                      : 'No data'}
                </CardTitle>
              </CardHeader>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>MTTA / MTTR ({analytics.incidentCount} incidents)</CardDescription>
                <CardTitle className="text-xl">
                  {analytics.mttaSeconds !== null ? `${analytics.mttaSeconds}s` : 'N/A'} /{' '}
                  {analytics.mttrSeconds !== null ? `${analytics.mttrSeconds}s` : 'N/A'}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Hourly Latency &amp; Check Outcomes ({analytics.successfulChecks}/{analytics.totalChecks} passed)
              </CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              {analytics.latencyTrend.length === 0 ? (
                <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
                  No probe samples collected within the selected window.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analytics.latencyTrend}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                    <XAxis dataKey="bucket" tickFormatter={(v: string) => v.slice(5, 16)} fontSize={11} />
                    <YAxis fontSize={11} unit="ms" />
                    <Tooltip />
                    <Bar dataKey="avgLatencyMs" fill="hsl(var(--primary))" name="Avg Latency (ms)" />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Saved &amp; Downloadable Reports</CardTitle>
              <CardDescription>Snapshot immutable analytics history and download CSV/PDF reports.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canWrite && (
                <form onSubmit={handleGenerateReport} className="flex gap-2 max-w-lg">
                  <Input
                    required
                    placeholder="Weekly Availability Review"
                    value={reportTitle}
                    onChange={(e) => setReportTitle(e.target.value)}
                  />
                  <Button type="submit" size="sm">
                    <FilePlus2 className="h-4 w-4 mr-1.5" /> Save Snapshot
                  </Button>
                </form>
              )}

              {reports.length === 0 ? (
                <p className="text-sm text-muted-foreground">No saved reports yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {reports.map((r) => (
                    <div key={r.id} className="border rounded p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm">{r.title}</p>
                        <p className="text-muted-foreground font-mono">
                          {r.timeRangePreset} ({r.timezone}) • Generated {new Date(r.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{r.reportType}</Badge>
                        <Button variant="outline" size="sm" onClick={() => void handleDownload(r.id, ReportFormat.CSV)}>
                          <Download className="h-3.5 w-3.5 mr-1" /> CSV
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => void handleDownload(r.id, ReportFormat.PDF)}>
                          <Download className="h-3.5 w-3.5 mr-1" /> PDF
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
