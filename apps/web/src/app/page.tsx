import * as React from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Globe,
  Layers,
  Radio,
  Server,
  Shield,
  Zap,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export default function DashboardOverviewPage() {
  const monitoringModules = [
    {
      title: 'Synthetic Website & API',
      description: 'HTTP/S, SSL expiry, DNS records, TCP ports with 4-tier SSRF defense.',
      icon: Globe,
      phase: 'Phase 3',
      status: 'Engine Architected',
    },
    {
      title: 'Server & OS Telemetry',
      description: 'Outbound-only daemon via systeminformation with zero inbound ports and zero RCE.',
      icon: Server,
      phase: 'Phase 4',
      status: 'Protocol Specified',
    },
    {
      title: 'Application Heartbeats',
      description: "Passive dead-man's snitch endpoints for cron jobs, ETL pipelines, and workers.",
      icon: Clock,
      phase: 'Phase 5',
      status: 'Schema Ready',
    },
    {
      title: 'Network & SNMP Bridge',
      description: 'Internal subnet probing and SNMP v2c/v3 telemetry via on-premises agent.',
      icon: Radio,
      phase: 'Phase 5',
      status: 'Topology Designed',
    },
    {
      title: 'Security & Audit Stream',
      description: 'Syslog ingestion, SSH brute-force triggers, and immutable tenant audit logs.',
      icon: Shield,
      phase: 'Phase 5',
      status: 'Security Hardened',
    },
    {
      title: 'IoT & Environmental Sensors',
      description: 'Read-only telemetry for data center temperatures, humidity, PDUs, and UPS units.',
      icon: Layers,
      phase: 'Phase 5',
      status: 'Read-Only Gate',
    },
  ];

  const architecturalPillars = [
    {
      label: 'Multi-Tenant Data Isolation',
      desc: 'Enforced via Prisma Client Extensions injecting organizationId on every query.',
      icon: Database,
    },
    {
      label: 'Decoupled Queue Backbone',
      desc: 'BullMQ and Redis 7 asynchronous workers handling ingestion and synthetic checks.',
      icon: Zap,
    },
    {
      label: 'Zero-RCE Outbound Agent',
      desc: 'Lightweight daemon running only pre-compiled metrics with local WAL buffering.',
      icon: Shield,
    },
    {
      label: 'Real-Time WebSocket Streams',
      desc: 'Live telemetry gateway delivering sub-second chart updates to the dashboard.',
      icon: Activity,
    },
  ];

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 rounded-xl bg-card border shadow-sm">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold tracking-tight text-foreground">
              Watchtower Platform Control Center
            </h2>
            <Badge variant="success">Phase 1 Foundation Active</Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Commercial-grade multi-tenant monitoring platform development environment.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" asChild>
            <a
              href="http://localhost:4000/api/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="gap-1.5"
            >
              <span>Swagger API Docs</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </Button>
          <Button size="sm" asChild>
            <a
              href="http://localhost:4000/api/v1/health/readiness"
              target="_blank"
              rel="noopener noreferrer"
            >
              Verify API Health
            </a>
          </Button>
        </div>
      </div>

      {/* Notice Banner */}
      <div className="flex items-start gap-3 p-4 rounded-lg bg-primary/5 border border-primary/20 text-sm text-foreground">
        <AlertCircle className="h-5 w-5 text-primary shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold text-primary">Foundational State Notice</p>
          <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
            Phase 1 establishes the strict TypeScript monorepo, NestJS backend API, Next.js dashboard UI, Prisma PostgreSQL models, and BullMQ worker infrastructure. In accordance with Phase 1 boundaries, active metric collection engines and real-world probing will be enabled in subsequent sequential phases.
          </p>
        </div>
      </div>

      {/* 6 Monitoring Disciplines Matrix */}
      <div>
        <div className="mb-4">
          <h3 className="text-base font-semibold text-foreground">
            Six Monitoring Disciplines & Architectural Status
          </h3>
          <p className="text-xs text-muted-foreground">
            Core observability modules scheduled for sequential activation.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {monitoringModules.map((mod) => {
            const Icon = mod.icon;
            return (
              <Card key={mod.title} className="hover:border-primary/40 transition-colors">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <div className="h-9 w-9 rounded-md bg-muted/80 flex items-center justify-center text-foreground">
                      <Icon className="h-5 w-5" />
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {mod.phase}
                    </Badge>
                  </div>
                  <CardTitle className="text-sm font-semibold mt-3">
                    {mod.title}
                  </CardTitle>
                  <CardDescription className="text-xs leading-relaxed">
                    {mod.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pt-0">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground border-t pt-3">
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                    <span>{mod.status}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* Architecture Foundations Summary */}
      <div>
        <div className="mb-4">
          <h3 className="text-base font-semibold text-foreground">
            Core Architectural Safeguards
          </h3>
          <p className="text-xs text-muted-foreground">
            Non-negotiable security and reliability tenets embedded in the code foundation.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {architecturalPillars.map((p) => {
            const Icon = p.icon;
            return (
              <div
                key={p.label}
                className="p-5 rounded-lg border bg-card/60 space-y-2 hover:bg-card transition-colors"
              >
                <div className="h-8 w-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  <Icon className="h-4 w-4" />
                </div>
                <h4 className="font-semibold text-sm text-foreground">{p.label}</h4>
                <p className="text-xs text-muted-foreground leading-relaxed">{p.desc}</p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
