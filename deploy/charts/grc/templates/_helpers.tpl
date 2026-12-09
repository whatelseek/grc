{{- define "grc.labels" -}}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/part-of: grc
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version | replace "+" "_" }}
{{- end -}}

{{- define "grc.backendImage" -}}
{{- if .Values.backend.image.digest -}}
{{ printf "%s@%s" .Values.backend.image.repository .Values.backend.image.digest }}
{{- else -}}
{{ printf "%s:%s" .Values.backend.image.repository .Values.backend.image.tag }}
{{- end -}}
{{- end -}}

{{- define "grc.webImage" -}}
{{- if .Values.web.image.digest -}}
{{ printf "%s@%s" .Values.web.image.repository .Values.web.image.digest }}
{{- else -}}
{{ printf "%s:%s" .Values.web.image.repository .Values.web.image.tag }}
{{- end -}}
{{- end -}}
