'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type OsTab = 'windows' | 'linux' | 'macos';

export default function AgentInstallGuidePage() {
  const [tab, setTab] = React.useState<OsTab>('windows');
  const apiBase =
    process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm">
            <Link href="/agents">
              <ArrowLeft className="h-4 w-4 mr-1" />
              Agents
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Install Watchtower Agent</h1>
            <p className="text-sm text-muted-foreground">
              Cross-platform read-only monitoring daemon using outbound-only HTTPS connections.
            </p>
          </div>
        </div>
        <Button asChild size="sm">
          <Link href="/agents/enroll">Generate Token</Link>
        </Button>
      </div>

      <div className="flex gap-2">
        <Button
          variant={tab === 'windows' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('windows')}
        >
          Windows
        </Button>
        <Button
          variant={tab === 'linux' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('linux')}
        >
          Linux (systemd)
        </Button>
        <Button
          variant={tab === 'macos' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setTab('macos')}
        >
          macOS (launchd)
        </Button>
      </div>

      {tab === 'windows' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              Windows 10 / 11 / Windows Server
            </CardTitle>
            <CardDescription>
              Credentials are protected via Windows DPAPI CurrentUser scope and runs under NT AUTHORITY\LOCAL SERVICE.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <p className="font-medium mb-1">1. Install & Enroll via PowerShell</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`powershell -ExecutionPolicy Bypass -File .\\apps\\agent\\scripts\\install-windows.ps1 \`
  -EnrollmentToken "<YOUR_ENROLLMENT_TOKEN>" \`
  -ApiUrl "${apiBase}"`}
              </pre>
            </div>
            <div>
              <p className="font-medium mb-1">2. Start / Stop Background Task</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`Start-ScheduledTask -TaskName "WatchtowerAgent"
Stop-ScheduledTask -TaskName "WatchtowerAgent"`}
              </pre>
            </div>
            <div>
              <p className="font-medium mb-1">3. Uninstall & Purge Local Credentials</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`powershell -ExecutionPolicy Bypass -File .\\apps\\agent\\scripts\\uninstall-windows.ps1`}
              </pre>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'linux' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              Linux (Ubuntu / Debian / RHEL with systemd)
            </CardTitle>
            <CardDescription>
              Runs under an unprivileged system account (`watchtower`) with `NoNewPrivileges=true` and `ProtectSystem=strict`.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <p className="font-medium mb-1">1. Install & Enroll systemd Service</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`sudo bash ./apps/agent/scripts/install-linux.sh "<YOUR_ENROLLMENT_TOKEN>" "${apiBase}"`}
              </pre>
            </div>
            <div>
              <p className="font-medium mb-1">2. Service Control & Logs</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`sudo systemctl status watchtower-agent
sudo systemctl restart watchtower-agent
sudo journalctl -u watchtower-agent -f`}
              </pre>
            </div>
            <div>
              <p className="font-medium mb-1">3. Clean Removal</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`sudo bash ./apps/agent/scripts/uninstall-linux.sh`}
              </pre>
            </div>
          </CardContent>
        </Card>
      )}

      {tab === 'macos' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Terminal className="h-4 w-4" />
              macOS (launchd Daemon)
            </CardTitle>
            <CardDescription>
              Stores agent secrets in macOS Keychain when available with launchd lifecycle supervision.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <div>
              <p className="font-medium mb-1">1. Install & Enroll launchd Daemon</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`sudo bash ./apps/agent/scripts/install-macos.sh "<YOUR_ENROLLMENT_TOKEN>" "${apiBase}"`}
              </pre>
            </div>
            <div>
              <p className="font-medium mb-1">2. Start / Stop launchd Service</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`sudo launchctl start io.watchtower.agent
sudo launchctl stop io.watchtower.agent`}
              </pre>
            </div>
            <div>
              <p className="font-medium mb-1">3. Uninstall</p>
              <pre className="rounded bg-muted p-3 text-xs overflow-x-auto font-mono">
{`sudo bash ./apps/agent/scripts/uninstall-macos.sh`}
              </pre>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-6 text-xs text-muted-foreground flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-foreground text-sm">Security Guarantees</p>
            <p className="mt-1">
              Watchtower Agent opens zero inbound TCP/UDP ports, never executes remote shell commands, never collects CLI process arguments or user files, and communicates solely over authenticated outbound HTTPS requests.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
