import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin, logAdminAction } from "@/lib/admin";
import { AuthError } from "@/lib/auth";

export async function GET(request: Request) {
  try {
    await requireAdmin();
    const kind = new URL(request.url).searchParams.get("kind") || "countries";

    if (kind === "countries") {
      return NextResponse.json({
        countries: await prisma.country.findMany({ orderBy: { name: "asc" }, include: { _count: { select: { states: true } } } }),
      });
    }
    if (kind === "states") {
      const [states, countries] = await Promise.all([
        prisma.state.findMany({ orderBy: { name: "asc" }, include: { country: { select: { name: true } }, _count: { select: { cities: true } } } }),
        prisma.country.findMany({ orderBy: { name: "asc" } }),
      ]);
      return NextResponse.json({ states, countries });
    }
    if (kind === "cities") {
      const [cities, states] = await Promise.all([
        prisma.city.findMany({ orderBy: { name: "asc" }, include: { state: { select: { name: true, country: { select: { name: true } } } } } }),
        prisma.state.findMany({ orderBy: { name: "asc" }, include: { country: { select: { name: true } } } }),
      ]);
      return NextResponse.json({ cities, states });
    }
    return NextResponse.json({ error: "Unknown location kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Failed to load locations" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin();
    const body = await request.json();

    if (body.kind === "country") {
      const country = await prisma.country.create({
        data: { name: body.name, code: String(body.code).toUpperCase(), dialCode: body.dialCode || null },
      });
      await logAdminAction({ adminId: admin.id, action: "CREATE_COUNTRY", entityType: "Country", entityId: country.id });
      return NextResponse.json({ country }, { status: 201 });
    }
    if (body.kind === "state") {
      const state = await prisma.state.create({ data: { name: body.name, countryId: body.countryId } });
      await logAdminAction({ adminId: admin.id, action: "CREATE_STATE", entityType: "State", entityId: state.id });
      return NextResponse.json({ state }, { status: 201 });
    }
    if (body.kind === "city") {
      const city = await prisma.city.create({ data: { name: body.name, stateId: body.stateId } });
      await logAdminAction({ adminId: admin.id, action: "CREATE_CITY", entityType: "City", entityId: city.id });
      return NextResponse.json({ city }, { status: 201 });
    }
    return NextResponse.json({ error: "Invalid location kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Failed to create location" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    await requireAdmin();
    const { kind, id, isActive } = await request.json();
    if (kind === "country") return NextResponse.json({ country: await prisma.country.update({ where: { id }, data: { isActive } }) });
    if (kind === "state") return NextResponse.json({ state: await prisma.state.update({ where: { id }, data: { isActive } }) });
    if (kind === "city") return NextResponse.json({ city: await prisma.city.update({ where: { id }, data: { isActive } }) });
    return NextResponse.json({ error: "Invalid kind" }, { status: 400 });
  } catch (err) {
    if (err instanceof AuthError) return NextResponse.json({ error: err.message }, { status: err.status });
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }
}
