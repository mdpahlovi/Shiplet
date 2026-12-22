{{/*
Expand the name of the chart.
*/}}
{{- define "shiplet.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Create a default fully qualified app name.
*/}}
{{- define "shiplet.fullname" -}}
{{- if .Values.fullnameOverride }}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- $name := default .Chart.Name .Values.nameOverride }}
{{- if contains $name .Release.Name }}
{{- .Release.Name | trunc 63 | trimSuffix "-" }}
{{- else }}
{{- printf "%s-%s" .Release.Name $name | trunc 63 | trimSuffix "-" }}
{{- end }}
{{- end }}
{{- end }}

{{/*
Create chart name and version as used by the chart label.
*/}}
{{- define "shiplet.chart" -}}
{{- printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Common labels shared across all resources in this release.
*/}}
{{- define "shiplet.commonLabels" -}}
helm.sh/chart: {{ include "shiplet.chart" . }}
{{- if .Chart.AppVersion }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
{{- end }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end }}

{{/*
Base instance identity labels shared by all component selectors and manifests.
*/}}
{{- define "shiplet.instanceLabels" -}}
app.kubernetes.io/name: {{ include "shiplet.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Selector labels for the Shiplet application.
*/}}
{{- define "shiplet.selectorLabels" -}}
{{ include "shiplet.instanceLabels" . }}
app.kubernetes.io/component: app
{{- end }}

{{/*
Full labels for the Shiplet application.
*/}}
{{- define "shiplet.labels" -}}
{{ include "shiplet.commonLabels" . }}
{{ include "shiplet.selectorLabels" . }}
{{- end }}

{{/*
Secret name for Shiplet application environment secrets.
*/}}
{{- define "shiplet.secretName" -}}
{{- default (printf "%s-secret" (include "shiplet.fullname" .)) .Values.secret.existingSecret }}
{{- end }}

{{/*
ClusterIssuer labels.
*/}}
{{- define "shiplet.clusterIssuer.labels" -}}
{{ include "shiplet.commonLabels" . }}
{{ include "shiplet.instanceLabels" . }}
app.kubernetes.io/component: cluster-issuer
{{- end }}

{{/*
PostgreSQL helpers.
*/}}
{{- define "shiplet.postgresql.fullname" -}}
postgresql
{{- end }}

{{- define "shiplet.postgresql.selectorLabels" -}}
{{ include "shiplet.instanceLabels" . }}
app.kubernetes.io/component: postgresql
{{- end }}

{{- define "shiplet.postgresql.labels" -}}
{{ include "shiplet.commonLabels" . }}
{{ include "shiplet.postgresql.selectorLabels" . }}
{{- end }}

{{- define "shiplet.postgresql.secretName" -}}
{{- default (printf "%s-auth" (include "shiplet.postgresql.fullname" .)) .Values.postgresql.auth.existingSecret }}
{{- end }}

{{- define "shiplet.postgresql.host" -}}
{{- printf "%s.%s.svc.cluster.local" (include "shiplet.postgresql.fullname" .) .Release.Namespace }}
{{- end }}

{{/*
BuildKit helpers.
*/}}
{{- define "shiplet.buildkit.fullname" -}}
buildkitd
{{- end }}

{{- define "shiplet.buildkit.selectorLabels" -}}
{{ include "shiplet.instanceLabels" . }}
app.kubernetes.io/component: buildkit
{{- end }}

{{- define "shiplet.buildkit.labels" -}}
{{ include "shiplet.commonLabels" . }}
{{ include "shiplet.buildkit.selectorLabels" . }}
{{- end }}

{{- define "shiplet.buildkit.addr" -}}
{{- printf "tcp://%s.%s.svc.cluster.local:1234" (include "shiplet.buildkit.fullname" .) .Release.Namespace }}
{{- end }}

{{/*
Registry helpers.
*/}}
{{- define "shiplet.registry.fullname" -}}
registry
{{- end }}

{{- define "shiplet.registry.selectorLabels" -}}
{{ include "shiplet.instanceLabels" . }}
app.kubernetes.io/component: registry
{{- end }}

{{- define "shiplet.registry.labels" -}}
{{ include "shiplet.commonLabels" . }}
{{ include "shiplet.registry.selectorLabels" . }}
{{- end }}

{{- define "shiplet.registry.secretName" -}}
{{- printf "%s-auth" (include "shiplet.registry.fullname" .) }}
{{- end }}

{{- define "shiplet.registry.host" -}}
{{- printf "%s.%s.svc.cluster.local" (include "shiplet.registry.fullname" .) .Release.Namespace }}
{{- end }}

{{/*
Registry proxy helpers.
*/}}
{{- define "shiplet.registryProxy.fullname" -}}
registry-proxy
{{- end }}

{{- define "shiplet.registryProxy.selectorLabels" -}}
{{ include "shiplet.instanceLabels" . }}
app.kubernetes.io/component: registry-proxy
{{- end }}

{{- define "shiplet.registryProxy.labels" -}}
{{ include "shiplet.commonLabels" . }}
{{ include "shiplet.registryProxy.selectorLabels" . }}
{{- end }}
