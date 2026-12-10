'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FlaskConical,
  ShieldCheck,
} from 'lucide-react';
import {
  DnsRecordType,
  MonitorDto,
  MonitorType,
  TestMonitorCheckResultDto,
} from '@watchtower/shared';
import { useAuth } from '@/contexts/auth-context';
import { ApiClientError, apiRequest } from '@/lib/api-client';
import { CheckOutcomeBadge } from '@/components/monitors/monitor-status-badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const MONITOR_TYPE_OPTIONS: Array<{
  value: MonitorType;
  label: string;
  hint: string;
  placeholder: string;
}> = [
  {
    value: MonitorType.HTTPS,
    label: 'HTTPS Website',
    hint: 'Monitor public HTTPS endpoints, response latency, and expected status codes.',
    placeholder: 'https://status.example.com/health',
  },
  {
    value: MonitorType.HTTP,
    label: 'HTTP Website',
    hint: 'Monitor plain HTTP web endpoints.',
    placeholder: 'http://example.com',
  },
  {
    value: MonitorType.API,
    label: 'API Endpoint (GET)',
    hint: 'Verify JSON/REST API GET endpoints and SLA latency.',
    placeholder: 'https://api.example.com/v1/health',
  },
  {
    value: MonitorType.SSL_CERTIFICATE,
    label: 'SSL / TLS Certificate',
    hint: 'Track certificate validity, issuer, hostname match, and expiration.',
    placeholder: 'example.com',
  },
  {
    value: MonitorType.DNS,
    label: 'DNS Record',
    hint: 'Verify A, AAAA, CNAME, MX, or TXT resolution.',
    placeholder: 'example.com',
  },
  {
    value: MonitorType.TCP_PORT,
    label: 'TCP Port Connectivity',
    hint: 'Check authorized public hostname and TCP port reachability.',
    placeholder: 'mail.example.com',
  },
];

export default function NewMonitorPage() {
  const router = useRouter();
  const { activeOrganization } = useAuth();

  const [name, setName] = React.useState('');
  const [type, setType] = React.useState<MonitorType>(MonitorType.HTTPS);
  const [target, setTarget] = React.useState('');
  const [port, setPort] = React.useState<string>('443');
  const [intervalSeconds, setIntervalSeconds] = React.useState('60');
  const [timeoutMs, setTimeoutMs] = React.useState('10000');
  const [expectedCodesRaw, setExpectedCodesRaw] = React.useState('200');
  const [followRedirects, setFollowRedirects] = React.useState(false);
  const [dnsRecordType, setDnsRecordType] = React.useState<DnsRecordType>(DnsRecordType.A);
  const [expectedDnsRaw, setExpectedDnsRaw] = React.useState('');
  const [sslWarningDays, setSslWarningDays] = React.useState('14');
  const [failureThreshold, setFailureThreshold] = React.useState('3');
  const [recoveryThreshold, setRecoveryThreshold] = React.useState('2');
  const [authorizedConfirmed, setAuthorizedConfirmed] = React.useState(false);

  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isTesting, setIsTesting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [testResult, setTestResult] = React.useState<TestMonitorCheckResultDto | null>(null);

  const selectedOption =
    MONITOR_TYPE_OPTIONS.find((item) => item.value === type) ?? MONITOR_TYPE_OPTIONS[0]!;

  const isWebType =
    type === MonitorType.HTTP || type === MonitorType.HTTPS || type === MonitorType.API;

  function buildPayload() {
    const parsedCodes = expectedCodesRaw
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599);

    const parsedDns = expectedDnsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    return {
      name: name.trim() || `${selectedOption.label} Check`,
      type,
      target: target.trim(),
      port:
        type === MonitorType.TCP_PORT || type === MonitorType.SSL_CERTIFICATE
          ? Number(port) || undefined
          : undefined,
      intervalSeconds: Number(intervalSeconds),
      timeoutMs: Number(timeoutMs),
      expectedStatusCodes: parsedCodes.length > 0 ? parsedCodes : [200],
      followRedirects,
      dnsRecordType: type === MonitorType.DNS ? dnsRecordType : undefined,
      expectedDnsValues: type === MonitorType.DNS ? parsedDns : [],
      sslExpiryWarningDays: Number(sslWarningDays) || 14,
      failureThreshold: Number(failureThreshold) || 3,
      recoveryThreshold: Number(recoveryThreshold) || 2,
      authorizedTargetConfirmed: authorizedConfirmed,
    };
  }

  async function handleTestProbe() {
    if (!activeOrganization) return;
    setError(null);
    setTestResult(null);
    setIsTesting(true);
    try {
      const payload = buildPayload();
      const result = await apiRequest<TestMonitorCheckResultDto>(
        `/organizations/${activeOrganization.id}/monitors/test`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: {
            type: payload.type,
            target: payload.target,
            port: payload.port,
            timeoutMs: payload.timeoutMs,
            expectedStatusCodes: payload.expectedStatusCodes,
            followRedirects: payload.followRedirects,
            dnsRecordType: payload.dnsRecordType,
            expectedDnsValues: payload.expectedDnsValues,
            sslExpiryWarningDays: payload.sslExpiryWarningDays,
            authorizedTargetConfirmed: payload.authorizedTargetConfirmed,
          },
        },
      );
      setTestResult(result);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Test check failed.');
    } finally {
      setIsTesting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrganization) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const created = await apiRequest<MonitorDto>(
        `/organizations/${activeOrganization.id}/monitors`,
        {
          method: 'POST',
          organizationId: activeOrganization.id,
          body: buildPayload(),
        },
      );
      router.push(`/monitors/${created.id}`);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to create monitor.',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/monitors">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Back
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Create Monitor</h1>
          <p className="text-sm text-muted-foreground">
            Configure a validated synthetic check for{' '}
            <span className="font-medium text-foreground">
              {activeOrganization?.name ?? 'your organization'}
            </span>
            .
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)}>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Monitor Configuration</CardTitle>
            <CardDescription>{selectedOption.hint}</CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="monitor-name">Monitor Name</Label>
                <Input
                  id="monitor-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Production API Health"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="monitor-type">Check Type</Label>
                <select
                  id="monitor-type"
                  value={type}
                  onChange={(e) => {
                    const nextType = e.target.value as MonitorType;
                    setType(nextType);
                    if (nextType === MonitorType.SSL_CERTIFICATE && !port) {
                      setPort('443');
                    }
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  {MONITOR_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="monitor-target">
                  {isWebType ? 'Target URL' : 'Target Hostname / Domain'}
                </Label>
                <Input
                  id="monitor-target"
                  required
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder={selectedOption.placeholder}
                />
                <p className="text-xs text-muted-foreground">
                  SSRF guard rejects loopback, private RFC 1918, and link-local destinations.
                </p>
              </div>

              {(type === MonitorType.TCP_PORT || type === MonitorType.SSL_CERTIFICATE) && (
                <div className="space-y-2">
                  <Label htmlFor="monitor-port">Port</Label>
                  <Input
                    id="monitor-port"
                    type="number"
                    min={1}
                    max={65535}
                    required={type === MonitorType.TCP_PORT}
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    placeholder="443"
                  />
                </div>
              )}
            </div>

            {isWebType && (
              <div className="grid gap-4 sm:grid-cols-2 border-t pt-4">
                <div className="space-y-2">
                  <Label htmlFor="expected-status">Expected HTTP Status Codes</Label>
                  <Input
                    id="expected-status"
                    value={expectedCodesRaw}
                    onChange={(e) => setExpectedCodesRaw(e.target.value)}
                    placeholder="200, 204"
                  />
                </div>

                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={followRedirects}
                      onChange={(e) => setFollowRedirects(e.target.checked)}
                      className="rounded border-input"
                    />
                    Follow validated HTTP redirects (max 3 hops)
                  </label>
                </div>
              </div>
            )}

            {type === MonitorType.DNS && (
              <div className="grid gap-4 sm:grid-cols-2 border-t pt-4">
                <div className="space-y-2">
                  <Label htmlFor="dns-record-type">DNS Record Type</Label>
                  <select
                    id="dns-record-type"
                    value={dnsRecordType}
                    onChange={(e) => setDnsRecordType(e.target.value as DnsRecordType)}
                    className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                  >
                    {Object.values(DnsRecordType).map((rec) => (
                      <option key={rec} value={rec}>
                        {rec}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="expected-dns">Expected Record Values (Optional)</Label>
                  <Input
                    id="expected-dns"
                    value={expectedDnsRaw}
                    onChange={(e) => setExpectedDnsRaw(e.target.value)}
                    placeholder="93.184.216.34"
                  />
                </div>
              </div>
            )}

            {type === MonitorType.SSL_CERTIFICATE && (
              <div className="border-t pt-4 max-w-xs space-y-2">
                <Label htmlFor="ssl-warning-days">Expiry Warning Window (Days)</Label>
                <Input
                  id="ssl-warning-days"
                  type="number"
                  min={1}
                  max={365}
                  value={sslWarningDays}
                  onChange={(e) => setSslWarningDays(e.target.value)}
                />
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-4 border-t pt-4">
              <div className="space-y-2">
                <Label htmlFor="interval-seconds">Check Interval</Label>
                <select
                  id="interval-seconds"
                  value={intervalSeconds}
                  onChange={(e) => setIntervalSeconds(e.target.value)}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
                >
                  <option value="30">Every 30s (Verified Domain)</option>
                  <option value="60">Every 1 minute</option>
                  <option value="300">Every 5 minutes</option>
                  <option value="900">Every 15 minutes</option>
                  <option value="1800">Every 30 minutes</option>
                  <option value="3600">Every 1 hour</option>
                </select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="timeout-ms">Timeout (ms)</Label>
                <Input
                  id="timeout-ms"
                  type="number"
                  min={1000}
                  max={30000}
                  step={500}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="failure-threshold">Failure Threshold</Label>
                <Input
                  id="failure-threshold"
                  type="number"
                  min={1}
                  max={20}
                  value={failureThreshold}
                  onChange={(e) => setFailureThreshold(e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="recovery-threshold">Recovery Threshold</Label>
                <Input
                  id="recovery-threshold"
                  type="number"
                  min={1}
                  max={20}
                  value={recoveryThreshold}
                  onChange={(e) => setRecoveryThreshold(e.target.value)}
                />
              </div>
            </div>

            <div className="rounded-lg border bg-muted/40 p-4">
              <label className="flex items-start gap-3 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={authorizedConfirmed}
                  onChange={(e) => setAuthorizedConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-input"
                  required
                />
                <span>
                  <strong className="flex items-center gap-1.5 font-medium text-foreground">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    Target Ownership & Authorization Confirmation
                  </strong>
                  <span className="block text-xs text-muted-foreground mt-0.5">
                    I confirm that our organization owns or is explicitly authorized to probe this destination endpoint.
                  </span>
                </span>
              </label>
            </div>
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
            <Button
              type="button"
              variant="outline"
              disabled={!target.trim() || !authorizedConfirmed || isTesting}
              onClick={() => void handleTestProbe()}
            >
              <FlaskConical className="h-4 w-4 mr-1.5" />
              {isTesting ? 'Probing target...' : 'Test Configuration'}
            </Button>

            <Button
              type="submit"
              disabled={isSubmitting || !target.trim() || !authorizedConfirmed}
            >
              {isSubmitting ? 'Creating Monitor...' : 'Create Monitor'}
            </Button>
          </CardFooter>
        </Card>
      </form>

      {testResult && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-base flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-primary" />
                Live Probe Result
              </CardTitle>
              <CheckOutcomeBadge outcome={testResult.outcome} />
            </div>
          </CardHeader>
          <CardContent className="text-sm space-y-2">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <span className="text-xs text-muted-foreground block">Response Time</span>
                <span className="font-mono font-medium">{testResult.responseTimeMs} ms</span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">HTTP Status</span>
                <span className="font-mono font-medium">
                  {testResult.statusCode ?? 'N/A'}
                </span>
              </div>
              <div>
                <span className="text-xs text-muted-foreground block">DNS / TCP</span>
                <span className="font-mono font-medium">
                  {testResult.dnsLookupMs ?? '—'}ms / {testResult.tcpConnectMs ?? '—'}ms
                </span>
              </div>
            </div>
            {testResult.errorMessage && (
              <p className="text-xs text-destructive bg-destructive/10 p-2 rounded">
                {testResult.errorCode ? `[${testResult.errorCode}] ` : ''}
                {testResult.errorMessage}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
