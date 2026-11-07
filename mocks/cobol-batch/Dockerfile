# Builds the CUSTMAST batch with GnuCOBOL and writes CUSTMAST.DAT into /out.
#   docker build -t bridge-cobol-batch mocks/cobol-batch
#   docker run --rm -v "$PWD/mocks/cobol-batch/.out:/out" bridge-cobol-batch
FROM debian:bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends gnucobol \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /batch
COPY cobol/ ./cobol/
# Default GnuCOBOL dialect: big-endian COMP, COMP-3 sign nibbles C/D, RECORD SEQUENTIAL without separators.
RUN cobc -x -I cobol -o custmast cobol/CUSTMAST.cbl

WORKDIR /out
CMD ["/batch/custmast"]
